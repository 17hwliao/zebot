export function formatToolDetails(item) {
  if (item.command) return `${item.command}\n\n${item.aggregatedOutput || ''}`;
  if (item.changes) return item.changes.map((change) => `${change.path}\n${change.diff || ''}`).join('\n');
  return JSON.stringify(item.arguments ?? item.prompt ?? item.action ?? {}, null, 2);
}

export function formatPetActionStatus(status) {
  if (status === 'played') return '已执行';
  if (status === 'queued') return '排队中';
  if (status === 'dropped') return '已跳过';
  return '';
}

/**
 * Updates an already-rendered streaming item DOM record in place without
 * rebuilding sibling history nodes. Returns true if patched in place.
 */
export function patchRenderedItem(record, item, itemTextFn) {
  if (!record || !item) return false;
  if (['userMessage', 'agentMessage', 'plan'].includes(item.type)) {
    if (!record.content) return false;
    const nextText = typeof itemTextFn === 'function' ? itemTextFn(item) : (item.text ?? '');
    if (record.content.textContent !== nextText) {
      record.content.textContent = nextText;
    }
    return true;
  }
  if (record.details) {
    const nextDetails = formatToolDetails(item);
    if (record.details.textContent !== nextDetails) {
      record.details.textContent = nextDetails;
    }
    return true;
  }
  return false;
}
