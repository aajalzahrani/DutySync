"use strict";
const { replaceAsciiControls } = require("./shared/asciiControls");



const PRIMARY_OWNER_EMPLOYEE_ID = "7838";
const TECHNICAL_SUPPORT_COLLECTION = "technicalSupportRequests";
const TECHNICAL_SUPPORT_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const TECHNICAL_SUPPORT_STATUSES = new Set(["in_process", "solved"]);
const TITLE_MIN_LENGTH = 4;
const TITLE_MAX_LENGTH = 100;
const DESCRIPTION_MIN_LENGTH = 10;
const DESCRIPTION_MAX_LENGTH = 2000;
const REQUEST_LIST_LIMIT = 60;
const OWNER_LIST_LIMIT = 200;

function cleanText(value, maxLength = 0) {
  const text = String(value ?? "").normalize("NFKC").replace(/\r\n/g, "\n").trim();
  return maxLength > 0 ? text.slice(0, maxLength) : text;
}

function cleanFileName(value, contentType) {
  const fallback = contentType === "image/png" ? "screenshot.png" : "screenshot.jpg";
  const raw = replaceAsciiControls(cleanText(value, 120), "_").replace(/[\\/:*?"<>|]/g, "_");
  return raw || fallback;
}

function normalizeStatus(value) {
  const status = cleanText(value).toLowerCase();
  if (!TECHNICAL_SUPPORT_STATUSES.has(status)) throw new Error("invalid_status");
  return status;
}

function statusLabel(status) {
  return status === "solved" ? "Solved" : "In Process";
}

function timestampMillis(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value && typeof value.toDate === "function") return value.toDate().getTime();
  if (typeof value?.seconds === "number") return value.seconds * 1000;
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function validateBase64Image(input = {}) {
  const base64 = String(input.fileContentBase64 || "").replace(/\s+/g, "");
  const contentType = cleanText(input.contentType).toLowerCase();
  if (!base64) return null;
  if (contentType !== "image/jpeg" && contentType !== "image/png") throw new Error("unsupported_image");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.length % 4 === 1) throw new Error("invalid_image");
  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length || buffer.length > TECHNICAL_SUPPORT_MAX_IMAGE_BYTES) throw new Error("image_too_large");
  const declaredBytes = Number(input.byteSize || 0);
  if (declaredBytes > 0 && declaredBytes !== buffer.length) throw new Error("invalid_image_size");
  const jpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const png = buffer.length >= 8
    && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
  if ((contentType === "image/jpeg" && !jpeg) || (contentType === "image/png" && !png)) throw new Error("image_type_mismatch");
  return {
    buffer,
    contentType,
    fileName: cleanFileName(input.fileName, contentType),
    byteSize: buffer.length,
    extension: contentType === "image/png" ? "png" : "jpg",
  };
}

function safeRequestView(id, data = {}) {
  return {
    id: String(id || ""),
    requesterEmployeeId: cleanText(data.requesterEmployeeId),
    requesterName: cleanText(data.requesterName) || "DutySync user",
    title: cleanText(data.title),
    description: cleanText(data.description),
    status: TECHNICAL_SUPPORT_STATUSES.has(data.status) ? data.status : "in_process",
    statusLabel: statusLabel(data.status),
    hasAttachment: data.hasAttachment === true,
    attachmentName: data.hasAttachment === true ? cleanText(data.attachmentName) : "",
    attachmentContentType: data.hasAttachment === true ? cleanText(data.attachmentContentType) : "",
    attachmentByteSize: data.hasAttachment === true ? Number(data.attachmentByteSize || 0) : 0,
    createdAtMs: timestampMillis(data.createdAt),
    updatedAtMs: timestampMillis(data.updatedAt),
    solvedAtMs: timestampMillis(data.solvedAt),
  };
}

function errorCodeForImage(error) {
  const code = String(error?.message || error || "");
  return ["unsupported_image", "invalid_image", "image_too_large", "invalid_image_size", "image_type_mismatch"].includes(code)
    ? code
    : "invalid_image";
}

function createTechnicalSupportHandler({
  admin,
  db,
  HttpsError,
  resolveAuthenticatedEmployee,
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  createNotificationOnce,
  assertPrimaryOwnerActor,
  primaryOwnerEmployeeId = PRIMARY_OWNER_EMPLOYEE_ID,
}) {
  if (!admin || !db || !HttpsError || !resolveAuthenticatedEmployee || !canonicalEmployeeId || !evaluateEmployeeAccess || !todayIsoRiyadh || !createNotificationOnce || !assertPrimaryOwnerActor) {
    throw new Error("Technical Support dependencies are incomplete.");
  }

  function canonicalActorId(actor) {
    try {
      return canonicalEmployeeId(actor?.data?.employeeIdNormalized || actor?.data?.employeeId || actor?.id);
    } catch {
      return "";
    }
  }

  function assertActiveActor(actor) {
    const access = evaluateEmployeeAccess(actor?.data || {}, todayIsoRiyadh(new Date()));
    if (!access.allowed) throw new HttpsError("permission-denied", "This action is not available for your account.");
    const employeeId = canonicalActorId(actor);
    if (!employeeId) throw new HttpsError("permission-denied", "Employee identity is unavailable.");
    return employeeId;
  }

  function supportCollection() {
    return db.collection(TECHNICAL_SUPPORT_COLLECTION);
  }

  function requestRef(requestId) {
    return supportCollection().doc(cleanText(requestId, 120));
  }

  async function loadRequestForOwner(requestId) {
    const cleanId = cleanText(requestId, 120);
    if (!cleanId) throw new HttpsError("invalid-argument", "Request is required.");
    const snap = await requestRef(cleanId).get();
    if (!snap.exists) throw new HttpsError("not-found", "This request is no longer available.");
    return snap;
  }

  async function loadAuthorizedRequest(actor, payload, ownerMode = false) {
    const requestId = cleanText(payload.requestId, 120);
    if (!requestId) throw new HttpsError("invalid-argument", "Request is required.");
    if (ownerMode) {
      assertPrimaryOwnerActor(actor);
      return loadRequestForOwner(requestId);
    }
    const snap = await requestRef(requestId).get();
    if (!snap.exists) throw new HttpsError("not-found", "This request is no longer available.");
    const data = snap.data() || {};
    if (canonicalEmployeeId(data.requesterEmployeeId) !== canonicalActorId(actor)) throw new HttpsError("permission-denied", "This request is not available for your account.");
    return snap;
  }

  async function createRequest(actor, payload, actorEmployeeId) {
    const title = cleanText(payload.title, TITLE_MAX_LENGTH + 1);
    const description = cleanText(payload.description, DESCRIPTION_MAX_LENGTH + 1);
    if (title.length < TITLE_MIN_LENGTH || title.length > TITLE_MAX_LENGTH) {
      throw new HttpsError("invalid-argument", "Enter a short title for the issue.");
    }
    if (description.length < DESCRIPTION_MIN_LENGTH || description.length > DESCRIPTION_MAX_LENGTH) {
      throw new HttpsError("invalid-argument", "Add a little more detail about the issue.");
    }

    let image = null;
    if (payload.fileContentBase64) {
      try {
        image = validateBase64Image(payload);
      } catch (error) {
        const code = errorCodeForImage(error);
        if (code === "image_too_large") throw new HttpsError("invalid-argument", "The image must be 2 MB or smaller.");
        throw new HttpsError("invalid-argument", "Choose a supported image and try again.");
      }
    }

    const ref = supportCollection().doc();
    const requestId = ref.id;
    const now = admin.firestore.FieldValue.serverTimestamp();
    const requesterName = cleanText(actor?.data?.fullName || actor?.data?.employeeName || actor?.data?.name, 120) || `Employee ${actorEmployeeId}`;
    let attachmentPath = "";

    if (image) {
      attachmentPath = `technical-support/requests/${requestId}/screenshot.${image.extension}`;
      const file = admin.storage().bucket().file(attachmentPath);
      await file.save(image.buffer, {
        resumable: false,
        validation: "md5",
        metadata: {
          contentType: image.contentType,
          cacheControl: "private, max-age=0, no-store",
          metadata: {
            requestId,
            requesterEmployeeId: actorEmployeeId,
          },
        },
      });
    }

    try {
      await ref.create({
        requestId,
        requesterEmployeeId: actorEmployeeId,
        requesterEmployeeDocumentId: String(actor.id),
        requesterAuthUid: String(actor.callerUid || ""),
        requesterName,
        title,
        description,
        status: "in_process",
        statusRevision: 1,
        hasAttachment: Boolean(image),
        attachmentPath: image ? attachmentPath : null,
        attachmentName: image?.fileName || null,
        attachmentContentType: image?.contentType || null,
        attachmentByteSize: image?.byteSize || 0,
        createdAt: now,
        updatedAt: now,
        solvedAt: null,
      });
    } catch (error) {
      if (attachmentPath) await admin.storage().bucket().file(attachmentPath).delete({ ignoreNotFound: true }).catch(() => null);
      throw error;
    }

    try {
      await createNotificationOnce({
        db,
        admin,
        eventKey: `technical_support:new:${requestId}:${primaryOwnerEmployeeId}`,
        recipientEmployeeId: primaryOwnerEmployeeId,
        type: "technical_support",
        title: "New support request",
        body: `${requesterName} submitted a new support request.`,
        pushTitle: "New support request",
        pushBody: "A new technical support request is waiting for review.",
        entityType: "technical_support_owner",
        entityId: requestId,
        targetRoute: "ProfileGroupDetail",
        data: {
          requestId,
          status: "in_process",
          delivery: { inApp: true, push: true },
          shouldPush: true,
        },
      });
    } catch (error) {
      console.error("Technical Support owner notification failed", requestId, error?.message || error);
    }

    const created = await ref.get();
    return { request: safeRequestView(created.id, created.data() || {}) };
  }

  async function listMyRequests(actor) {
    const actorId = canonicalActorId(actor);
    const snap = await supportCollection().where("requesterEmployeeId", "==", actorId).limit(REQUEST_LIST_LIMIT).get();
    const requests = snap.docs
      .map((docSnap) => safeRequestView(docSnap.id, docSnap.data() || {}))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    return { requests };
  }

  async function listOwnerRequests(actor) {
    assertPrimaryOwnerActor(actor);
    const snap = await supportCollection().limit(OWNER_LIST_LIMIT).get();
    const requests = snap.docs
      .map((docSnap) => safeRequestView(docSnap.id, docSnap.data() || {}))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    return { requests };
  }

  async function getAttachment(actor, payload) {
    const ownerMode = payload.ownerMode === true;
    const snap = await loadAuthorizedRequest(actor, payload, ownerMode);
    const data = snap.data() || {};
    const path = cleanText(data.attachmentPath, 400);
    if (!data.hasAttachment || !path) throw new HttpsError("not-found", "No image is attached to this request.");
    const [buffer] = await admin.storage().bucket().file(path).download();
    if (!buffer.length || buffer.length > TECHNICAL_SUPPORT_MAX_IMAGE_BYTES) throw new HttpsError("data-loss", "The attached image could not be opened.");
    return {
      attachment: {
        contentType: cleanText(data.attachmentContentType) || "image/jpeg",
        fileName: cleanFileName(data.attachmentName, data.attachmentContentType),
        byteSize: buffer.length,
        base64: buffer.toString("base64"),
      },
    };
  }

  async function setOwnerStatus(actor, payload) {
    assertPrimaryOwnerActor(actor);
    let status;
    try { status = normalizeStatus(payload.status); } catch { throw new HttpsError("invalid-argument", "Choose a valid request status."); }
    const snap = await loadRequestForOwner(payload.requestId);
    const before = snap.data() || {};
    const previousStatus = TECHNICAL_SUPPORT_STATUSES.has(before.status) ? before.status : "in_process";
    if (previousStatus === status) return { request: safeRequestView(snap.id, before) };

    const nextRevision = Math.max(1, Number(before.statusRevision || 1) + 1);
    const patch = {
      status,
      statusRevision: nextRevision,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      solvedAt: status === "solved" ? admin.firestore.FieldValue.serverTimestamp() : null,
    };
    await snap.ref.update(patch);

    if (status === "solved") {
      try {
        await createNotificationOnce({
          db,
          admin,
          eventKey: `technical_support:solved:${snap.id}:${nextRevision}`,
          recipientEmployeeId: before.requesterEmployeeId,
          type: "technical_support",
          title: "Request solved",
          body: "Your technical support request has been solved.",
          pushTitle: "Request solved",
          pushBody: "Your technical support request has been solved.",
          entityType: "technical_support_request",
          entityId: snap.id,
          targetRoute: "ProfileGroupDetail",
          data: {
            requestId: snap.id,
            status: "solved",
            delivery: { inApp: true, push: true },
            shouldPush: true,
          },
        });
      } catch (error) {
        console.error("Technical Support requester notification failed", snap.id, error?.message || error);
      }
    }

    const updated = await snap.ref.get();
    return { request: safeRequestView(updated.id, updated.data() || {}) };
  }

  return async function technicalSupportHandler(payload = {}, context = {}) {
    const actor = await resolveAuthenticatedEmployee(context, payload);
    const actorEmployeeId = assertActiveActor(actor);
    const action = cleanText(payload.action).toLowerCase();

    switch (action) {
      case "create_request": return createRequest(actor, payload, actorEmployeeId);
      case "list_my_requests": return listMyRequests(actor);
      case "get_attachment": return getAttachment(actor, payload);
      case "owner_list_requests": assertPrimaryOwnerActor(actor); return listOwnerRequests(actor);
      case "owner_set_status": return setOwnerStatus(actor, payload);
      default: throw new HttpsError("invalid-argument", "Unsupported Technical Support action.");
    }
  };
}

module.exports = {
  PRIMARY_OWNER_EMPLOYEE_ID,
  TECHNICAL_SUPPORT_COLLECTION,
  TECHNICAL_SUPPORT_MAX_IMAGE_BYTES,
  TECHNICAL_SUPPORT_STATUSES,
  createTechnicalSupportHandler,
  safeRequestView,
  validateBase64Image,
};
