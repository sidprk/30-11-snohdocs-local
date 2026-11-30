const idValidator = (req, res, next) => {
  const isInteger = (val) => {
    if (val === undefined || val === null) return true;
    const str = String(val).trim();
    if (str === "" || str.toLowerCase() === "null" || str.toLowerCase() === "undefined") return true;
    return /^\d+$/.test(str);
  };

  const isIdKey = (key) => {
    const k = key.toLowerCase();
    // Exclude non-database integer ID parameters like tabId, clientId, sessionId, tokenId, socketId
    if (["tabid", "tab", "clientid", "sessionid", "tokenid", "socketid"].includes(k)) return false;
    // Match exact 'id', ending with '_id' (snake_case) or 'id' (camelCase, e.g. userId)
    return k === "id" || k.endsWith("_id") || k.endsWith("id");
  };

  // Check req.params
  for (const key of Object.keys(req.params)) {
    if (isIdKey(key)) {
      if (!isInteger(req.params[key])) {
        return res.status(400).json({ message: `Invalid ID format for parameter: ${key}` });
      }
    }
  }

  // Check req.query
  for (const key of Object.keys(req.query)) {
    if (isIdKey(key)) {
      if (!isInteger(req.query[key])) {
        return res.status(400).json({ message: `Invalid ID format for query: ${key}` });
      }
    }
  }

  // Check req.body
  for (const key of Object.keys(req.body)) {
    if (isIdKey(key)) {
      const val = req.body[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          const itemVal = (typeof item === "object" && item !== null && item.id !== undefined) ? item.id : item;
          if (!isInteger(itemVal)) {
            return res.status(400).json({ message: `Invalid ID format in body array: ${key}` });
          }
        }
      } else {
        const valToCheck = (typeof val === "object" && val !== null && val.id !== undefined) ? val.id : val;
        if (!isInteger(valToCheck)) {
          return res.status(400).json({ message: `Invalid ID format in body: ${key}` });
        }
      }
    }
  }

  next();
};

module.exports = idValidator;
