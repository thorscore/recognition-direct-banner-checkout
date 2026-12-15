// This preload is used only by the isolated private preview service.
const liveFetch = globalThis.fetch;
globalThis.fetch = (input, options = {}) => {
  const url = new URL(String(input));
  const method = (options.method || 'GET').toUpperCase();
  const permitted = url.origin === 'https://recognition-direct.bs.run' &&
    ((url.pathname === '/dry-erase-magnet' && method === 'GET') ||
     (url.pathname === '/item/quote' && method === 'POST'));
  if (!permitted) throw new Error('Private preview blocked external operation: ' + url.hostname + url.pathname);
  return liveFetch(input, options);
};
