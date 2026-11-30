const DEFAULT_ID_PARAMS = [
  "id",
  "documentId",
  "folderId",
  "versionId",
  "groupId",
  "userId",
  "roleId",
];

const isNumericIdentifier = (value) => {
  if (value === undefined || value === null) return true;

  const normalized = String(value).trim().toLowerCase();
  if (normalized === "" || normalized === "null" || normalized === "undefined") {
    return true;
  }

  return /^\d+$/.test(normalized);
};

const applyIdParamValidation = (router, paramNames = DEFAULT_ID_PARAMS) => {
  paramNames.forEach((paramName) => {
    router.param(paramName, (req, res, next, value) => {
      if (!isNumericIdentifier(value)) {
        return res.status(400).json({
          message: `Invalid ID format for parameter: ${paramName}`,
        });
      }

      return next();
    });
  });

  return router;
};

module.exports = {
  DEFAULT_ID_PARAMS,
  applyIdParamValidation,
};
