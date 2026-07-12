const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const admin = require(path.join(root, 'functions', 'node_modules', 'firebase-admin'));
const { canonicalEmployeeId, normalizeEmail, normalizeName } = require(path.join(root, 'functions', 'employeeIdentity'));

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : '';
}

function maskEmail(value) {
  const email = normalizeEmail(value);
  if (!email || !email.includes('@')) return email ? '[invalid email hidden]' : '';
  const [local, domain] = email.split('@');
  const maskedLocal = local.length <= 1 ? '*' : `${local[0]}${'*'.repeat(Math.min(6, local.length - 1))}`;
  const domainParts = domain.split('.');
  const maskedDomain = domainParts.map((part, index) => index === domainParts.length - 1 ? part : `${part.slice(0, 1)}***`).join('.');
  return `${maskedLocal}@${maskedDomain}`;
}

function sanitizeName(value) {
  const name = normalizeName(value);
  if (!name) return '';
  return name.split(' ').map((part) => `${part.slice(0, 1)}${part.length > 1 ? '***' : ''}`).join(' ');
}

function identityFields(data, collection) {
  const employeeId = String(data.employeeId || data.orienteeId || '').trim();
  const employeeIdNormalized = String(data.employeeIdNormalized || data.orienteeIdNormalized || '').trim();
  const name = data.fullName || data.employeeName || data.displayName || data.staffProfile?.displayName || data.orienteeProfileSummary?.displayName;
  const email = data.email || data.staffProfile?.email || data.kfmcEmail || data.orienteeProfileSummary?.kfmcEmail;
  return {
    collection,
    employeeId,
    employeeIdNormalized,
    sanitizedName: sanitizeName(name),
    maskedEmail: maskEmail(email),
    hasAuthLink: Boolean(data.authUid),
    hasActivatedAccount: data.accountStatus === 'activated',
  };
}

function samePersonEvidence(rawData, canonicalData, collection) {
  const raw = identityFields(rawData, collection);
  const canonical = identityFields(canonicalData, collection);
  const rawEmail = normalizeEmail(rawData.email || rawData.staffProfile?.email || rawData.kfmcEmail || rawData.orienteeProfileSummary?.kfmcEmail);
  const canonicalEmail = normalizeEmail(canonicalData.email || canonicalData.staffProfile?.email || canonicalData.kfmcEmail || canonicalData.orienteeProfileSummary?.kfmcEmail);
  const rawName = normalizeName(rawData.fullName || rawData.employeeName || rawData.displayName || rawData.staffProfile?.displayName || rawData.orienteeProfileSummary?.displayName).toLowerCase();
  const canonicalName = normalizeName(canonicalData.fullName || canonicalData.employeeName || canonicalData.displayName || canonicalData.staffProfile?.displayName || canonicalData.orienteeProfileSummary?.displayName).toLowerCase();
  const idsMatch = Boolean(raw.employeeId || raw.employeeIdNormalized)
    && canonicalEmployeeId(raw.employeeIdNormalized || raw.employeeId) === canonicalEmployeeId(canonical.employeeIdNormalized || canonical.employeeId);
  const emailMatches = Boolean(rawEmail && canonicalEmail && rawEmail === canonicalEmail);
  const nameMatches = Boolean(rawName && canonicalName && rawName === canonicalName);
  return {
    appearsSamePerson: emailMatches || (idsMatch && nameMatches),
    evidence: { idsMatch, emailMatches, nameMatches },
  };
}

async function findCollectionCollisions(db, collectionName) {
  const snapshot = await db.collection(collectionName).get();
  const documents = new Map(snapshot.docs.map((doc) => [doc.id, doc.data() || {}]));
  const collisions = [];
  for (const [rawDocumentId, rawData] of documents) {
    const canonicalDocumentId = canonicalEmployeeId(rawDocumentId);
    if (!canonicalDocumentId || canonicalDocumentId === rawDocumentId || !documents.has(canonicalDocumentId)) continue;
    const canonicalData = documents.get(canonicalDocumentId);
    collisions.push({
      collection: collectionName,
      rawDocumentId,
      canonicalDocumentId,
      raw: identityFields(rawData, collectionName),
      canonical: identityFields(canonicalData, collectionName),
      ...samePersonEvidence(rawData, canonicalData, collectionName),
    });
  }
  return { documentsRead: snapshot.size, collisions };
}

function printHuman(report) {
  console.log(`Employee identity duplicate preflight (read-only) - project: ${report.projectId}`);
  console.log(`Documents read: ${report.documentsRead}; collisions: ${report.collisionCount}`);
  report.collisions.forEach((item, index) => {
    console.log(`\n${index + 1}. ${item.collection}: ${item.rawDocumentId} -> ${item.canonicalDocumentId}`);
    console.log(`   Raw fields: employeeId=${item.raw.employeeId || '-'}, normalized=${item.raw.employeeIdNormalized || '-'}, name=${item.raw.sanitizedName || '-'}, email=${item.raw.maskedEmail || '-'}, auth=${item.raw.hasAuthLink}, activated=${item.raw.hasActivatedAccount}`);
    console.log(`   Canonical fields: employeeId=${item.canonical.employeeId || '-'}, normalized=${item.canonical.employeeIdNormalized || '-'}, name=${item.canonical.sanitizedName || '-'}, email=${item.canonical.maskedEmail || '-'}, auth=${item.canonical.hasAuthLink}, activated=${item.canonical.hasActivatedAccount}`);
    console.log(`   Appears same person: ${item.appearsSamePerson}; evidence=${JSON.stringify(item.evidence)}`);
  });
}

async function main() {
  if (!process.argv.includes('--confirm-read-only')) {
    throw new Error('Refusing to connect. Re-run with --confirm-read-only after verifying the project credentials.');
  }
  const credentialInput = argument('--credentials') || process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(root, 'serviceAccountKey.json');
  const credentialPath = path.resolve(credentialInput);
  if (!fs.existsSync(credentialPath)) throw new Error(`Credential file not found: ${credentialPath}`);
  const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
  if (!serviceAccount.project_id) throw new Error('Credential file has no project_id.');
  const requestedProject = argument('--project');
  if (requestedProject && requestedProject !== serviceAccount.project_id) {
    throw new Error(`Credential project ${serviceAccount.project_id} does not match --project ${requestedProject}.`);
  }

  admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: serviceAccount.project_id });
  const db = admin.firestore();
  const results = [];
  for (const collectionName of ['employees', 'orienteeDirectory']) {
    results.push(await findCollectionCollisions(db, collectionName));
  }
  const report = {
    generatedAt: new Date().toISOString(),
    projectId: serviceAccount.project_id,
    readOnly: true,
    collections: ['employees', 'orienteeDirectory'],
    documentsRead: results.reduce((sum, result) => sum + result.documentsRead, 0),
    collisionCount: results.reduce((sum, result) => sum + result.collisions.length, 0),
    collisions: results.flatMap((result) => result.collisions),
  };
  const format = String(argument('--format') || 'both').toLowerCase();
  if (format === 'human' || format === 'both') printHuman(report);
  if (format === 'json' || format === 'both') {
    if (format === 'both') console.log('\nJSON report:');
    console.log(JSON.stringify(report, null, 2));
  }
  if (!['human', 'json', 'both'].includes(format)) throw new Error('--format must be human, json, or both.');
}

main().catch((error) => {
  console.error(`Preflight failed: ${error.message}`);
  process.exitCode = 1;
}).finally(async () => {
  if (admin.apps.length) await admin.app().delete().catch(() => null);
});
