// Options page logic — save/load org ID and client ID

(function () {
  'use strict';

  const orgIdInput = document.getElementById('org-id');
  const clientIdInput = document.getElementById('client-id');
  const saveBtn = document.getElementById('save-btn');
  const testBtn = document.getElementById('test-btn');
  const statusEl = document.getElementById('status');

  // Load saved values
  chrome.storage.sync.get(['organizationId', 'googleClientId'], (result) => {
    if (result.organizationId) orgIdInput.value = result.organizationId;
    if (result.googleClientId) clientIdInput.value = result.googleClientId;
  });

  // Save
  saveBtn.addEventListener('click', () => {
    const orgId = orgIdInput.value.trim();
    const clientId = clientIdInput.value.trim();

    // Validate org ID format
    if (orgId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orgId)) {
      showStatus('Invalid Organization ID format. Should be a UUID.', 'error');
      return;
    }

    chrome.storage.sync.set({ organizationId: orgId, googleClientId: clientId }, () => {
      showStatus('Settings saved!', 'success');
    });
  });

  // Test connection to Claude.ai API
  testBtn.addEventListener('click', async () => {
    const orgId = orgIdInput.value.trim();
    if (!orgId) {
      showStatus('Enter an Organization ID first.', 'error');
      return;
    }

    showStatus('Testing connection...', 'success');

    try {
      // We need to test from a Claude.ai tab (content script)
      // Find an open Claude.ai tab
      const tabs = await chrome.tabs.query({ url: 'https://claude.ai/*' });

      if (tabs.length === 0) {
        showStatus('Open Claude.ai in a tab first, then try again.', 'error');
        return;
      }

      // Send test message to content script
      chrome.tabs.sendMessage(tabs[0].id, { action: 'ping' }, (response) => {
        if (chrome.runtime.lastError) {
          showStatus('Content script not loaded. Refresh the Claude.ai tab and try again.', 'error');
          return;
        }
        if (response && response.ok) {
          showStatus('Connection successful! Content script is running on Claude.ai.', 'success');
        }
      });
    } catch (err) {
      showStatus(`Test failed: ${err.message}`, 'error');
    }
  });

  function showStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = `status ${type}`;
  }
})();
