'use strict';

// Only the app's own top-level document may drive the backend.
//
// The window's webContents alone is not the identity of the page: a subframe shares it, and so does a document that
// replaced ours. The frame must be the main frame, and its document must be the page the window reports as loaded.
// The two URLs are compared without their query, fragment or trailing slash, so a reload with a hash is still the
// same document while a different file is not.
function normUrl(u) { return String(u == null ? '' : u).replace(/[?#].*$/, '').replace(/\/+$/, ''); }

function isTrustedMainFrame(event, expectedUrl, mainWebContents) {
  if (!event || !mainWebContents) return false;
  if (event.sender !== mainWebContents) return false;
  const frame = event.senderFrame;
  if (!frame || frame !== mainWebContents.mainFrame) return false;
  const reported = expectedUrl != null && expectedUrl !== '' ? expectedUrl : (typeof mainWebContents.getURL === 'function' ? mainWebContents.getURL() : '');
  const want = normUrl(reported);
  const got = normUrl(typeof frame.url === 'string' ? frame.url : '');
  return !!want && got === want;
}

module.exports = { isTrustedMainFrame, normUrl };
