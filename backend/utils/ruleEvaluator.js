// backend/utils/ruleEvaluator.js

/**
 * Evaluates a single condition object against the context snapshot.
 * @param {Object} cond - The condition: { field, op, value }
 * @param {Object} snapshot - The runtime snapshot: { file_size_mb, mimetype, filename, share_target_domain, ... }
 * @returns {Boolean}
 */
const evaluateCondition = (cond, snapshot) => {
  const { field, op, value } = cond;
  const snapshotVal = snapshot[field];

  if (snapshotVal === undefined) {
    return false;
  }

  switch (op) {
    case '=':
    case '==':
    case 'equals':
      return snapshotVal == value;
    case '!=':
    case 'not_equals':
      return snapshotVal != value;
    case '>':
      return Number(snapshotVal) > Number(value);
    case '>=':
      return Number(snapshotVal) >= Number(value);
    case '<':
      return Number(snapshotVal) < Number(value);
    case '<=':
      return Number(snapshotVal) <= Number(value);
    case 'contains':
      if (typeof snapshotVal === 'string') {
        return snapshotVal.toLowerCase().includes(String(value).toLowerCase());
      }
      if (Array.isArray(snapshotVal)) {
        return snapshotVal.includes(value);
      }
      return false;
    case 'not_contains':
      if (typeof snapshotVal === 'string') {
        return !snapshotVal.toLowerCase().includes(String(value).toLowerCase());
      }
      if (Array.isArray(snapshotVal)) {
        return !snapshotVal.includes(value);
      }
      return true;
    case 'in':
      if (Array.isArray(value)) {
        return value.includes(snapshotVal);
      }
      return false;
    case 'not_in':
      if (Array.isArray(value)) {
        return !value.includes(snapshotVal);
      }
      return true;
    case 'in_org_domain':
      return snapshotVal === true;
    case 'not_in_org_domain':
      return snapshotVal === true;
    default:
      return false;
  }
};

/**
 * Recursively evaluates a condition group (AND / OR).
 * @param {Object} rule - The rule object containing { operator, conditions } or a single condition
 * @param {Object} snapshot - The context snapshot
 * @returns {Boolean}
 */
const evaluateRule = (rule, snapshot) => {
  if (!rule) return true;

  // If it is a group with an operator
  if (rule.operator && Array.isArray(rule.conditions)) {
    const op = rule.operator.toUpperCase();
    if (op === 'AND') {
      return rule.conditions.every(c => evaluateRule(c, snapshot));
    } else if (op === 'OR') {
      return rule.conditions.some(c => evaluateRule(c, snapshot));
    }
    return false;
  }

  // Otherwise it's a leaf condition
  return evaluateCondition(rule, snapshot);
};

module.exports = {
  evaluateRule
};
