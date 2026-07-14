"use strict";

const aliases = require("./shared/roleAliases.json");
const canonicalRoles = ["employee", "orientee", "supervisor", "line_manager", "operation", "owner"];
const aliasMap = new Map();

function normalizeRoleToken(role) {
  return String(role || "employee").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

canonicalRoles.forEach((role) => {
  (aliases[role] || []).forEach((alias) => aliasMap.set(normalizeRoleToken(alias), role));
});

function normalizeRole(role) {
  return aliasMap.get(normalizeRoleToken(role)) || "employee";
}

function getRoleCapabilities(role) {
  const value = normalizeRole(role);
  return {
    canUseDashboard: ["owner", "operation", "line_manager", "supervisor"].includes(value),
    canUseManagement: ["owner", "operation", "line_manager"].includes(value),
    canManageEmployees: ["owner", "operation"].includes(value),
    canApproveRequests: ["owner", "operation"].includes(value),
    canViewReports: ["owner", "operation", "line_manager", "supervisor"].includes(value),
    canUploadRosters: ["owner", "operation"].includes(value),
    canViewPersonalAlerts: true,
  };
}

function roleMatches(value, expected) {
  return normalizeRole(value) === normalizeRole(expected);
}

module.exports = { getRoleCapabilities, normalizeRole, roleMatches };
