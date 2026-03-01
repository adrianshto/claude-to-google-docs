// Popup logic — communicates with content script (Claude.ai) and service worker (Google Docs API)

(function () {
  'use strict';

  // DOM refs
  const statusText = document.getElementById('status-text');
  const errorSection = document.getElementById('error-section');
  const errorMessage = document.getElementById('error-message');
  const retryBtn = document.getElementById('retry-btn');
  const notClaudeSection = document.getElementById('not-claude-section');
  const mainSection = document.getElementById('main-section');
  const successSection = document.getElementById('success-section');
  const docTitleInput = document.getElementById('doc-title');
  const artifactList = document.getElementById('artifact-list');
  const artifactCount = document.getElementById('artifact-count');
  const selectAllBtn = document.getElementById('select-all-btn');
  const deselectAllBtn = document.getElementById('deselect-all-btn');
  const createBtn = document.getElementById('create-btn');
  const createBtnText = document.getElementById('create-btn-text');
  const createBtnLoading = document.getElementById('create-btn-loading');
  const docLink = document.getElementById('doc-link');
  const copyLinkBtn = document.getElementById('copy-link-btn');
  const copiedMsg = document.getElementById('copied-msg');
  const openOptions = document.getElementById('open-options');

  let detectedArtifacts = [];

  // --- Init ---

  init();

  async function init() {
    // Load saved brief values
    loadSavedBriefValues();

    // Check if we're on a Claude.ai page
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.url || !tab.url.includes('claude.ai/chat/')) {
      showNotClaude();
      return;
    }

    // Try to detect artifacts
    try {
      await detectArtifacts(tab.id);
    } catch (err) {
      showError(err.message);
    }
  }

  // --- Artifact Detection ---

  async function detectArtifacts(tabId) {
    statusText.textContent = 'Detecting artifacts...';

    // Ensure content script is injected
    try {
      await chrome.tabs.sendMessage(tabId, { action: 'ping' });
    } catch {
      // Content script not loaded yet — inject it
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content/claude-content.js']
      });
    }

    // Request artifacts
    const response = await new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, { action: 'getArtifacts' }, (resp) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (resp && resp.error) {
          reject(new Error(resp.error));
        } else {
          resolve(resp);
        }
      });
    });

    detectedArtifacts = response.artifacts || [];
    docTitleInput.value = response.conversationName || '';

    renderArtifacts();
    showMain();

    if (detectedArtifacts.length === 0) {
      statusText.textContent = 'No artifacts found in this conversation.';
    } else {
      statusText.textContent = `Found ${detectedArtifacts.length} artifact(s)`;
    }

    updateCreateButton();
  }

  function renderArtifacts() {
    artifactList.innerHTML = '';
    artifactCount.textContent = `(${detectedArtifacts.length})`;

    detectedArtifacts.forEach((artifact, index) => {
      const item = document.createElement('div');
      item.className = 'artifact-item';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.dataset.index = index;
      checkbox.addEventListener('change', updateCreateButton);

      const number = document.createElement('span');
      number.className = 'artifact-number';
      number.textContent = `Script ${index + 1}`;

      const title = document.createElement('span');
      title.className = 'artifact-title';
      title.textContent = artifact.title;
      title.title = artifact.title;

      item.appendChild(checkbox);
      item.appendChild(number);
      item.appendChild(title);

      // Click row to toggle checkbox
      item.addEventListener('click', (e) => {
        if (e.target !== checkbox) {
          checkbox.checked = !checkbox.checked;
          checkbox.dispatchEvent(new Event('change'));
        }
      });

      artifactList.appendChild(item);
    });
  }

  // --- Brief Form ---

  function getBriefData() {
    return {
      callToAction: document.getElementById('brief-cta').value,
      headline: document.getElementById('brief-headline').value,
      facebookPage: document.getElementById('brief-fb-page').value,
      imagesVideos: document.getElementById('brief-images').value,
      instructions: document.getElementById('brief-instructions').value,
      hypothesis: document.getElementById('brief-hypothesis').value,
      problems: [
        document.getElementById('brief-problem1').value,
        document.getElementById('brief-problem2').value,
        document.getElementById('brief-problem3').value
      ],
      secondaryProblems: [
        document.getElementById('brief-sec-problem1').value,
        document.getElementById('brief-sec-problem2').value
      ],
      strategist: document.getElementById('brief-strategist').value,
      videoEditor: document.getElementById('brief-editor').value,
      videoLength: document.getElementById('brief-video-length').value,
      aspectRatio: document.getElementById('brief-aspect-ratio').value,
      actor: document.getElementById('brief-actor').value,
      angle: document.getElementById('brief-angle').value,
      awarenessStage: document.getElementById('brief-awareness').value,
      creator: document.getElementById('brief-creator').value,
      conceptCategory: document.getElementById('brief-concept-cat').value,
      newStructure: document.getElementById('brief-new-structure').value
    };
  }

  function saveBriefValues() {
    const data = getBriefData();
    chrome.storage.local.set({ lastBrief: data });
  }

  // First-run defaults
  const DEFAULTS = {
    callToAction: 'Shop Now',
    headline: '',
    facebookPage: '',
    imagesVideos: '',
    instructions: 'Each Variation should be tested against each photo',
    hypothesis: '',
    problems: ['', '', ''],
    secondaryProblems: ['', ''],
    strategist: '',
    videoEditor: 'None',
    videoLength: 'None',
    aspectRatio: 'None',
    actor: 'None',
    angle: '',
    awarenessStage: '',
    creator: '',
    conceptCategory: '',
    newStructure: 'N'
  };

  function loadSavedBriefValues() {
    chrome.storage.local.get(['lastBrief'], (result) => {
      const b = result.lastBrief || DEFAULTS;

      document.getElementById('brief-cta').value = b.callToAction ?? DEFAULTS.callToAction;
      document.getElementById('brief-headline').value = b.headline ?? DEFAULTS.headline;
      document.getElementById('brief-fb-page').value = b.facebookPage ?? DEFAULTS.facebookPage;
      document.getElementById('brief-images').value = b.imagesVideos ?? DEFAULTS.imagesVideos;
      document.getElementById('brief-instructions').value = b.instructions ?? DEFAULTS.instructions;
      document.getElementById('brief-hypothesis').value = b.hypothesis ?? DEFAULTS.hypothesis;
      document.getElementById('brief-problem1').value = (b.problems && b.problems[0]) ?? '';
      document.getElementById('brief-problem2').value = (b.problems && b.problems[1]) ?? '';
      document.getElementById('brief-problem3').value = (b.problems && b.problems[2]) ?? '';
      document.getElementById('brief-sec-problem1').value = (b.secondaryProblems && b.secondaryProblems[0]) ?? '';
      document.getElementById('brief-sec-problem2').value = (b.secondaryProblems && b.secondaryProblems[1]) ?? '';
      document.getElementById('brief-strategist').value = b.strategist ?? DEFAULTS.strategist;
      document.getElementById('brief-editor').value = b.videoEditor ?? DEFAULTS.videoEditor;
      document.getElementById('brief-video-length').value = b.videoLength ?? DEFAULTS.videoLength;
      document.getElementById('brief-aspect-ratio').value = b.aspectRatio ?? DEFAULTS.aspectRatio;
      document.getElementById('brief-actor').value = b.actor ?? DEFAULTS.actor;
      document.getElementById('brief-angle').value = b.angle ?? DEFAULTS.angle;
      document.getElementById('brief-awareness').value = b.awarenessStage ?? DEFAULTS.awarenessStage;
      document.getElementById('brief-creator').value = b.creator ?? DEFAULTS.creator;
      document.getElementById('brief-concept-cat').value = b.conceptCategory ?? DEFAULTS.conceptCategory;
      document.getElementById('brief-new-structure').value = b.newStructure ?? DEFAULTS.newStructure;
    });
  }

  // --- Create Google Doc ---

  function getSelectedArtifacts() {
    const checkboxes = artifactList.querySelectorAll('input[type="checkbox"]');
    const selected = [];
    checkboxes.forEach((cb) => {
      if (cb.checked) {
        selected.push(detectedArtifacts[parseInt(cb.dataset.index)]);
      }
    });
    return selected;
  }

  function updateCreateButton() {
    const hasArtifacts = getSelectedArtifacts().length > 0;
    createBtn.disabled = !hasArtifacts;
  }

  createBtn.addEventListener('click', async () => {
    const selectedArtifacts = getSelectedArtifacts();
    if (selectedArtifacts.length === 0) return;

    const briefData = getBriefData();
    const docTitle = docTitleInput.value.trim() || 'Untitled Brief';

    // Save brief values for next time
    saveBriefValues();

    // Show loading
    setLoading(true);

    try {
      // Send to service worker to create the Google Doc
      const response = await chrome.runtime.sendMessage({
        action: 'createGoogleDoc',
        docTitle,
        briefData,
        scripts: selectedArtifacts.map((a, i) => ({
          tabName: `Script ${i + 1}`,
          title: a.title,
          content: a.content
        }))
      });

      if (response.error) {
        throw new Error(response.error);
      }

      // Show success
      showSuccess(response.docUrl);
    } catch (err) {
      showError(err.message);
    } finally {
      setLoading(false);
    }
  });

  // --- Select/Deselect All ---

  selectAllBtn.addEventListener('click', () => {
    artifactList.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.checked = true;
    });
    updateCreateButton();
  });

  deselectAllBtn.addEventListener('click', () => {
    artifactList.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.checked = false;
    });
    updateCreateButton();
  });

  // --- Retry ---

  retryBtn.addEventListener('click', () => {
    errorSection.classList.add('hidden');
    init();
  });

  // --- Copy Link ---

  copyLinkBtn.addEventListener('click', () => {
    copyTitleAndLink();
  });

  // --- Options ---

  openOptions.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });

  // --- UI State ---

  function showMain() {
    mainSection.classList.remove('hidden');
    errorSection.classList.add('hidden');
    notClaudeSection.classList.add('hidden');
    successSection.classList.add('hidden');
  }

  function showError(msg) {
    errorMessage.textContent = msg;
    errorSection.classList.remove('hidden');
    mainSection.classList.add('hidden');
    notClaudeSection.classList.add('hidden');
    successSection.classList.add('hidden');
    statusText.textContent = 'Error';
  }

  function showNotClaude() {
    notClaudeSection.classList.remove('hidden');
    mainSection.classList.add('hidden');
    errorSection.classList.add('hidden');
    successSection.classList.add('hidden');
    statusText.textContent = 'Not on Claude.ai';
  }

  let lastDocTitle = '';
  let lastDocUrl = '';

  function showSuccess(docUrl) {
    successSection.classList.remove('hidden');
    mainSection.classList.add('hidden');
    errorSection.classList.add('hidden');
    docLink.href = docUrl;
    statusText.textContent = 'Done!';

    lastDocTitle = docTitleInput.value.trim() || 'Untitled Brief';
    lastDocUrl = docUrl;

    // Auto-copy title + link to clipboard
    copyTitleAndLink();
  }

  function copyTitleAndLink() {
    const text = `${lastDocTitle}\n${lastDocUrl}`;
    navigator.clipboard.writeText(text).then(() => {
      copiedMsg.classList.remove('hidden');
      setTimeout(() => copiedMsg.classList.add('hidden'), 2000);
    }).catch(() => {
      // Clipboard API may fail in popup — silent fallback
    });
  }

  function setLoading(loading) {
    createBtn.disabled = loading;
    createBtnText.classList.toggle('hidden', loading);
    createBtnLoading.classList.toggle('hidden', !loading);
  }
})();
