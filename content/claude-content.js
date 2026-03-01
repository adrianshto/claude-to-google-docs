// Content script for claude.ai — extracts artifacts from conversations
// Runs in the context of claude.ai pages, has access to session cookies

(function () {
  'use strict';

  // Listen for messages from the popup
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'getArtifacts') {
      handleGetArtifacts()
        .then(sendResponse)
        .catch(err => sendResponse({ error: err.message }));
      return true; // async response
    }

    if (request.action === 'ping') {
      sendResponse({ ok: true });
      return;
    }
  });

  // --- Main artifact extraction flow ---

  async function handleGetArtifacts() {
    const orgId = await getOrgId();
    const conversationId = getConversationIdFromUrl();

    if (!conversationId) {
      throw new Error('Not on a Claude conversation page. Navigate to a conversation first.');
    }

    const conversation = await fetchConversation(orgId, conversationId);
    const messages = getCurrentBranch(conversation);
    const artifacts = extractAllArtifacts(messages);

    return {
      conversationName: conversation.name || 'Untitled',
      artifacts
    };
  }

  // --- API calls ---

  async function getOrgId() {
    // Try stored org ID first
    const stored = await new Promise(resolve => {
      chrome.storage.sync.get(['organizationId'], result => resolve(result.organizationId));
    });
    if (stored) return stored;

    // Auto-fetch from API
    const resp = await fetch('https://claude.ai/api/organizations', {
      credentials: 'include',
      headers: { 'Accept': 'application/json' }
    });

    if (!resp.ok) throw new Error('Failed to fetch organization ID. Are you logged into Claude.ai?');

    const orgs = await resp.json();
    if (!orgs || orgs.length === 0) throw new Error('No organizations found.');

    const orgId = orgs[0].uuid;

    // Cache it
    chrome.storage.sync.set({ organizationId: orgId });
    return orgId;
  }

  function getConversationIdFromUrl() {
    // URL format: https://claude.ai/chat/{conversationId} or https://claude.ai/project/{projectId}/chat/{conversationId}
    const match = window.location.pathname.match(/\/chat\/([a-f0-9-]+)/);
    return match ? match[1] : null;
  }

  async function fetchConversation(orgId, conversationId) {
    const url = `https://claude.ai/api/organizations/${orgId}/chat_conversations/${conversationId}?tree=True&rendering_mode=messages&render_all_tools=true`;

    const resp = await fetch(url, {
      credentials: 'include',
      headers: { 'Accept': 'application/json' }
    });

    if (!resp.ok) throw new Error(`Failed to fetch conversation (${resp.status})`);
    return resp.json();
  }

  // --- Conversation tree traversal (from claude-exporter) ---

  function getCurrentBranch(data) {
    if (!data.chat_messages || data.chat_messages.length === 0) return [];

    const messageMap = new Map();
    for (const msg of data.chat_messages) {
      messageMap.set(msg.uuid, msg);
    }

    // Trace back from the leaf message
    const leafId = data.current_leaf_message_uuid;
    if (!leafId) return data.chat_messages; // fallback: return all

    const branch = [];
    let currentId = leafId;
    while (currentId && messageMap.has(currentId)) {
      const msg = messageMap.get(currentId);
      branch.unshift(msg);
      currentId = msg.parent_message_uuid;
    }

    return branch;
  }

  // --- Artifact extraction ---

  function extractAllArtifacts(messages) {
    const artifactMap = new Map(); // deduplicate by artifact ID, keep latest version

    for (const msg of messages) {
      if (msg.sender !== 'assistant') continue;

      // New format: tool_use content blocks
      if (msg.content && Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type !== 'tool_use') continue;

          // Only process blocks that look like artifacts:
          // - has input.command (create/rewrite/update) — artifact-specific field
          // - OR has display_content with a filename (rendered artifact)
          const isArtifact = block.input?.command ||
            (block.display_content?.filename) ||
            (block.display_content?.type === 'json_block');

          if (!isArtifact) continue;

          const artifact = extractFromToolUse(block);
          if (artifact && artifact.content) {
            const key = artifact.id || artifact.title || Math.random().toString();
            artifactMap.set(key, artifact);
          }
        }
      }

      // Legacy format: <antArtifact> tags in message text
      if (msg.text) {
        const legacyArtifacts = extractFromAntArtifactTags(msg.text);
        for (const a of legacyArtifacts) {
          if (a.content) {
            const key = a.id || a.title || Math.random().toString();
            artifactMap.set(key, a);
          }
        }
      }
    }

    return Array.from(artifactMap.values());
  }

  function extractFromToolUse(block) {
    // Always prefer input.title for human-readable artifact names
    const readableTitle = block.input?.title || null;

    // Method 1: display_content (has the actual content)
    if (block.display_content) {
      const dc = block.display_content;

      // code_block format (newer)
      if (dc.type === 'code_block' && dc.code) {
        return {
          id: block.input?.id || null,
          title: readableTitle || basenameNoExt(dc.filename) || 'Untitled',
          content: dc.code.trim(),
          language: dc.language || 'markdown',
          type: dc.language || 'markdown'
        };
      }

      // json_block format
      if (dc.type === 'json_block' && dc.json_block) {
        try {
          const parsed = JSON.parse(dc.json_block);
          if (parsed.filename || parsed.code) {
            return {
              id: block.input?.id || null,
              title: readableTitle || basenameNoExt(parsed.filename) || 'Untitled',
              content: (parsed.code || '').trim(),
              language: parsed.language || 'markdown',
              type: parsed.language || 'markdown'
            };
          }
        } catch (e) { /* skip malformed json */ }
      }
    }

    // Method 2: input field (direct artifact tool use)
    if (block.input) {
      const input = block.input;
      if (input.command === 'create' || input.command === 'rewrite') {
        return {
          id: input.id || null,
          title: input.title || 'Untitled',
          content: (input.content || '').trim(),
          language: input.language || 'markdown',
          type: input.type || 'text/markdown'
        };
      }
    }

    return null;
  }

  // Strip directory path and file extension: "/mnt/user-data/outputs/foo.md" → "foo"
  function basenameNoExt(filepath) {
    if (!filepath) return null;
    const basename = filepath.split('/').pop();
    return basename.replace(/\.[^.]+$/, '');
  }

  function extractFromAntArtifactTags(text) {
    const artifacts = [];
    const regex = /<antArtifact([^>]*)>([\s\S]*?)<\/antArtifact>/g;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const attrs = match[1];
      const content = match[2].trim();

      const title = extractAttr(attrs, 'title') || 'Untitled';
      const type = extractAttr(attrs, 'type') || 'text/markdown';
      const language = extractAttr(attrs, 'language') || 'markdown';

      artifacts.push({ title, content, language, type });
    }

    return artifacts;
  }

  function extractAttr(attrString, name) {
    const match = attrString.match(new RegExp(`${name}="([^"]*)"`));
    return match ? match[1] : null;
  }
})();
