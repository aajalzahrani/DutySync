const fs = require('fs');
const path = require('path');

const projectRoot = process.cwd();
const admin = require(path.join(projectRoot, 'functions', 'node_modules', 'firebase-admin'));
const {
  canonicalEmployeeId,
  normalizeEmail,
  normalizeName,
} = require(path.join(projectRoot, 'functions', 'employeeIdentity'));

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
  const maskedDomain = domainParts
    .map((part, index) => (index === domainParts.length - 1 ? part : `${part.slice(0, 1)}***`))
    .join('.');
  return `${maskedLocal}@${maskedDomain}`;
}

function sanitizeName(value) {
  const name = normalizeName(value);
  if (!name) return '';
  return name
    .split(' ')
    .map((part) => `${part.slice(0, 1)}${part.length > 1 ? '***' : ''}`)
    .join(' ');
}

function pickIdentity(data, docId) {
  const raw = String(
    data.employeeIdNormalized ||
    data.orienteeIdNormalized ||
    data.employeeId ||
    data.orienteeId ||
    docId ||
    ''
  ).trim();
  return canonicalEmployeeId(raw);
}

function pickEmail(data) {
  return normalizeEmail(
    data.email ||
    data.staffProfile?.email ||
    data.kfmcEmail ||
    data.orienteeProfileSummary?.kfmcEmail ||
    ''
  );
}

function summarize(collection, doc) {
  const data = doc.data() || {};
  return {
    collection,
    documentId: doc.id,
    canonicalIdentity: pickIdentity(data, doc.id),
    emailKey: pickEmail(data),
    maskedEmail: maskEmail(pickEmail(data)),
    sanitizedName: sanitizeName(
      data.fullName ||
      data.employeeName ||
      data.displayName ||
      data.staffProfile?.displayName ||
      data.orienteeProfileSummary?.displayName ||
      ''
    ),
    hasAuthLink: Boolean(data.authUid),
    activated: data.accountStatus === 'activated',
  };
}

function groupBy(items, keyFn) {
  const groups = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!key) continue;
    const bucket = groups.get(key) || [];
    bucket.push(item);
    groups.set(key, bucket);
  }
  return groups;
}

function duplicatesFromGroups(groups, differentIdentityRequired = false) {
  const result = [];
  for (const [key, items] of groups.entries()) {
    if (items.length < 2) continue;
    if (differentIdentityRequired) {
      const identities = new Set(items.map((item) => item.canonicalIdentity).filter(Boolean));
      if (identities.size < 2) continue;
    }
    result.push({ key, items });
  }
  return result;
}

function printGroup(title, groups) {
  console.log(`\n${title}: ${groups.length}`);
  groups.forEach((group, index) => {
    console.log(`${index + 1}. ${group.key}`);
    group.items.forEach((item) => {
      console.log(
        `   ${item.collection}/${item.documentId} identity=${item.canonicalIdentity || '-'} ` +
        `name=${item.sanitizedName || '-'} email=${item.maskedEmail || '-'} ` +
        `auth=${item.hasAuthLink} activated=${item.activated}`
      );
    });
  });
}

async function main() {
  if (!process.argv.includes('--confirm-read-only')) {
    throw new Error('Refusing to connect. Re-run with --confirm-read-only.');
  }

  const credentialInput = argument('--credentials') || path.join(projectRoot, 'serviceAccountKey.json');
  const credentialPath = path.resolve(credentialInput);
  if (!fs.existsSync(credentialPath)) throw new Error(`Credential file not found: ${credentialPath}`);

  const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
  const requestedProject = argument('--project');
  if (!serviceAccount.project_id) throw new Error('Credential file has no project_id.');
  if (requestedProject && requestedProject !== serviceAccount.project_id) {
    throw new Error(`Credential project ${serviceAccount.project_id} does not match --project ${requestedProject}.`);
  }

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id,
  });

  const db = admin.firestore();
  const collections = ['employees', 'orienteeDirectory'];
  const snapshots = {};
  const records = [];

  for (const collectionName of collections) {
    const snapshot = await db.collection(collectionName).get();
    snapshots[collectionName] = snapshot;
    snapshot.docs.forEach((doc) => records.push(summarize(collectionName, doc)));
  }

  const employees = records.filter((item) => item.collection === 'employees');
  const orientees = records.filter((item) => item.collection === 'orienteeDirectory');

  const duplicateEmployeeIdentity = duplicatesFromGroups(groupBy(employees, (item) => item.canonicalIdentity));
  const duplicateEmployeeEmail = duplicatesFromGroups(groupBy(employees, (item) => item.emailKey), true);
  const duplicateOrienteeIdentity = duplicatesFromGroups(groupBy(orientees, (item) => item.canonicalIdentity));
  const duplicateOrienteeEmail = duplicatesFromGroups(groupBy(orientees, (item) => item.emailKey), true);

  const crossCollectionEmail = [];
  const allByEmail = groupBy(records, (item) => item.emailKey);
  for (const [key, items] of allByEmail.entries()) {
    const collectionsPresent = new Set(items.map((item) => item.collection));
    const identities = new Set(items.map((item) => item.canonicalIdentity).filter(Boolean));
    if (collectionsPresent.size > 1 && identities.size > 1) crossCollectionEmail.push({ key, items });
  }

  const blockingCount =
    duplicateEmployeeIdentity.length +
    duplicateEmployeeEmail.length +
    duplicateOrienteeIdentity.length +
    duplicateOrienteeEmail.length +
    crossCollectionEmail.length;

  const publicGroups = (groups, keyType = 'identity') => groups.map((group) => ({
    key: keyType === 'email' ? maskEmail(group.key) : group.key,
    items: group.items.map((source) => { const item = { ...source }; delete item.emailKey; return item; }),
  }));

  const report = {
    generatedAt: new Date().toISOString(),
    projectId: serviceAccount.project_id,
    readOnly: true,
    documentsRead: records.length,
    counts: {
      employees: snapshots.employees.size,
      orienteeDirectory: snapshots.orienteeDirectory.size,
      duplicateEmployeeIdentity: duplicateEmployeeIdentity.length,
      duplicateEmployeeEmail: duplicateEmployeeEmail.length,
      duplicateOrienteeIdentity: duplicateOrienteeIdentity.length,
      duplicateOrienteeEmail: duplicateOrienteeEmail.length,
      crossCollectionEmailDifferentIdentity: crossCollectionEmail.length,
      blockingCount,
    },
    groups: {
      duplicateEmployeeIdentity: publicGroups(duplicateEmployeeIdentity),
      duplicateEmployeeEmail: publicGroups(duplicateEmployeeEmail, 'email'),
      duplicateOrienteeIdentity: publicGroups(duplicateOrienteeIdentity),
      duplicateOrienteeEmail: publicGroups(duplicateOrienteeEmail, 'email'),
      crossCollectionEmail: publicGroups(crossCollectionEmail, 'email'),
    },
  };

  console.log(`Expanded employee identity preflight (read-only) - project: ${report.projectId}`);
  console.log(`Documents read: ${report.documentsRead}; blocking groups: ${blockingCount}`);
  printGroup('Duplicate employees canonical identity', publicGroups(duplicateEmployeeIdentity));
  printGroup('Duplicate employees email across different identities', publicGroups(duplicateEmployeeEmail, 'email'));
  printGroup('Duplicate orienteeDirectory canonical identity', publicGroups(duplicateOrienteeIdentity));
  printGroup('Duplicate orienteeDirectory email across different identities', publicGroups(duplicateOrienteeEmail, 'email'));
  printGroup('Cross-collection same email with different identities', publicGroups(crossCollectionEmail, 'email'));
  console.log('\nJSON report:');
  console.log(JSON.stringify(report, null, 2));

  if (blockingCount > 0) process.exitCode = 2;
}

main()
  .catch((error) => {
    console.error(`Preflight failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (admin.apps.length) await admin.app().delete().catch(() => null);
  });
