// Service worker — handles Google OAuth and Google Docs/Drive API calls

console.log('[Claude2Docs] Service worker loaded');

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('[Claude2Docs] Message received:', request.action);
  if (request.action === 'createGoogleDoc') {
    handleCreateDoc(request)
      .then(result => {
        console.log('[Claude2Docs] Success:', result.docUrl);
        sendResponse(result);
      })
      .catch(err => {
        console.error('[Claude2Docs] Error:', err.message, err.stack);
        sendResponse({ error: err.message });
      });
    return true; // async
  }
});

// --- Main doc creation flow ---

async function handleCreateDoc({ docTitle, briefData, scripts }) {
  console.log('[Claude2Docs] Creating doc:', docTitle, 'with', scripts.length, 'scripts');
  const token = await getAuthToken();
  console.log('[Claude2Docs] Got auth token');

  // Step 1: Create a blank document
  const doc = await createDocument(token, docTitle);
  const docId = doc.documentId;

  // Get the first tab ID (may need a separate GET if create response lacks tabs)
  let firstTabId;
  if (doc.tabs && doc.tabs[0]) {
    firstTabId = doc.tabs[0].tabProperties.tabId;
  } else {
    // Fetch doc with tabs included
    const fullDoc = await getDocument(token, docId);
    firstTabId = fullDoc.tabs[0].tabProperties.tabId;
  }

  // Step 2: Rename first tab to "Brief" and add Script tabs
  const tabRequests = [
    {
      updateDocumentTabProperties: {
        tabProperties: { tabId: firstTabId, title: 'Brief' },
        fields: 'title'
      }
    }
  ];

  // Add a tab for each script
  scripts.forEach((script, index) => {
    tabRequests.push({
      addDocumentTab: {
        tabProperties: {
          title: script.tabName,
          index: index + 1
        }
      }
    });
  });

  const tabResponse = await batchUpdate(token, docId, tabRequests);

  // Collect new tab IDs from response
  const scriptTabIds = [];
  for (const reply of tabResponse.replies) {
    if (reply.addDocumentTab) {
      scriptTabIds.push(reply.addDocumentTab.tabProperties.tabId);
    }
  }

  // Step 3: Populate Brief tab
  const briefRequests = buildBriefContent(briefData, firstTabId);
  if (briefRequests.length > 0) {
    await batchUpdate(token, docId, briefRequests);
  }

  // Step 4: Populate Script tabs
  for (let i = 0; i < scripts.length; i++) {
    const tabId = scriptTabIds[i];
    if (!tabId) continue;

    const scriptRequests = buildScriptContent(scripts[i], tabId);
    if (scriptRequests.length > 0) {
      await batchUpdate(token, docId, scriptRequests);
    }
  }

  const docUrl = `https://docs.google.com/document/d/${docId}/edit`;

  // Step 5: Make doc editable by anyone with the link
  await shareDocAnyone(token, docId);
  console.log('[Claude2Docs] Doc shared: anyone with link can edit');

  // Open in new tab
  chrome.tabs.create({ url: docUrl });

  return { docUrl, docId };
}

// --- Brief content builder ---

function buildBriefContent(data, tabId) {
  // Build the full brief text content, then create formatting requests
  // We insert all text first, then apply formatting

  const lines = [];

  // Title
  lines.push({ text: 'Brief\n', style: 'HEADING_1' });

  // Fields before divider
  lines.push({ text: `Call To Action:  ${data.callToAction || ''}\n`, boldEnd: 17 });
  lines.push({ text: `Headline:  ${data.headline || ''}\n`, boldEnd: 10 });
  lines.push({ text: `Facebook Page:  ${data.facebookPage || ''}\n`, boldEnd: 15 });
  lines.push({ text: `Images/Videos:\n`, boldEnd: 14 });
  if (data.imagesVideos) {
    lines.push({ text: `    ${data.imagesVideos}\n`, indent: true });
  }

  // Instructions with divider
  lines.push({ text: '\n' }); // spacer
  lines.push({ text: `Instructions: ${data.instructions || ''}\n`, boldEnd: 13 });
  lines.push({ text: '\n', dividerAfter: true }); // divider line

  // Test Variable Content section
  lines.push({ text: 'Test Variable Content:\n', boldEnd: 22 });
  lines.push({ text: '\n' });
  lines.push({ text: `Hypothesis:  ${data.hypothesis || ''}\n`, boldEnd: 11 });

  // Problems
  const problems = (data.problems || []).filter(Boolean).join('  ·  ') || 'None';
  lines.push({ text: `Problems:  ${problems}\n`, boldEnd: 10 });

  const secProblems = (data.secondaryProblems || []).filter(Boolean).join('  ·  ') || 'None';
  lines.push({ text: `Secondary Problems:  ${secProblems}\n`, boldEnd: 20 });

  // Remaining fields
  lines.push({ text: `Strategist/scriptwriter:  ${data.strategist || 'None'}\n`, boldEnd: 25 });
  lines.push({ text: `Video Editor:  ${data.videoEditor || 'None'}\n`, boldEnd: 14 });
  lines.push({ text: `Video Length:  ${data.videoLength || 'None'}\n`, boldEnd: 14 });
  lines.push({ text: `Aspect Ratio:  ${data.aspectRatio || 'None'}\n`, boldEnd: 14 });
  lines.push({ text: `Actor:  ${data.actor || 'None'}\n`, boldEnd: 6 });
  lines.push({ text: `Angle/Mechanism:  ${data.angle || 'None'}\n`, boldEnd: 17 });
  lines.push({ text: `Awareness Stage/Level:  ${data.awarenessStage || 'None'}\n`, boldEnd: 23 });
  lines.push({ text: `Creator:  ${data.creator || 'None'}\n`, boldEnd: 8 });
  lines.push({ text: `Concept Category:  ${data.conceptCategory || 'None'}\n`, boldEnd: 18 });
  lines.push({ text: `New Structure?:  ${data.newStructure || 'N'}\n`, boldEnd: 16 });

  // Build requests: first insert all text, then apply formatting
  const requests = [];
  let currentIndex = 1; // Google Docs body starts at index 1

  // Insert all text
  const fullText = lines.map(l => l.text).join('');
  requests.push({
    insertText: {
      text: fullText,
      location: { index: 1, tabId }
    }
  });

  // Apply formatting
  let offset = 1;
  for (const line of lines) {
    const lineEnd = offset + line.text.length;

    // Heading style
    if (line.style === 'HEADING_1') {
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: offset, endIndex: lineEnd, tabId },
          paragraphStyle: { namedStyleType: 'HEADING_1' },
          fields: 'namedStyleType'
        }
      });
    }

    // Bold label (bold the first N characters of the line)
    if (line.boldEnd) {
      requests.push({
        updateTextStyle: {
          range: {
            startIndex: offset,
            endIndex: Math.min(offset + line.boldEnd, lineEnd - 1),
            tabId
          },
          textStyle: { bold: true },
          fields: 'bold'
        }
      });
    }

    // Divider (paragraph border bottom)
    if (line.dividerAfter) {
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: offset, endIndex: lineEnd, tabId },
          paragraphStyle: {
            borderBottom: {
              color: { color: { rgbColor: { red: 0.7, green: 0.7, blue: 0.7 } } },
              width: { magnitude: 1, unit: 'PT' },
              padding: { magnitude: 4, unit: 'PT' },
              dashStyle: 'SOLID'
            }
          },
          fields: 'borderBottom'
        }
      });
    }

    offset = lineEnd;
  }

  return requests;
}

// --- Script content builder ---

function cleanScriptContent(text) {
  return text
    .split('\n')
    .filter(line => {
      // Remove markdown horizontal rules (lines that are only dashes/asterisks/underscores)
      if (/^\s*[-*_]{3,}\s*$/.test(line)) return false;
      // Remove markdown headings (lines starting with #)
      if (/^\s*#{1,6}\s+/.test(line)) return false;
      return true;
    })
    .join('\n');
}

function buildScriptContent(script, tabId) {
  const requests = [];

  const cleaned = cleanScriptContent(script.content);

  requests.push({
    insertText: {
      text: cleaned + '\n',
      location: { index: 1, tabId }
    }
  });

  return requests;
}

// --- Google API helpers ---

async function getAuthToken() {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: true }, (token) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!token) {
        reject(new Error('Failed to get auth token. Please check your Google account.'));
        return;
      }
      resolve(token);
    });
  });
}

async function getDocument(token, docId) {
  const resp = await fetch(
    `https://docs.googleapis.com/v1/documents/${docId}?includeTabsContent=true`,
    {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    }
  );

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`Failed to get document: ${err.error?.message || resp.status}`);
  }

  return resp.json();
}

async function createDocument(token, title) {
  const resp = await fetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ title })
  });

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`Failed to create document: ${err.error?.message || resp.status}`);
  }

  return resp.json();
}

async function shareDocAnyone(token, docId) {
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${docId}/permissions`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        role: 'writer',
        type: 'anyone'
      })
    }
  );

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    console.warn('[Claude2Docs] Failed to share doc:', err.error?.message || resp.status);
    // Non-fatal — doc still works, just not shared
  }
}

async function batchUpdate(token, docId, requests) {
  const resp = await fetch(
    `https://docs.googleapis.com/v1/documents/${docId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ requests })
    }
  );

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`Docs API error: ${err.error?.message || resp.status}`);
  }

  return resp.json();
}
