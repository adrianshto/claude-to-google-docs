# Claude to Google Docs

Chrome extension that extracts ad copy artifacts from Claude.ai conversations and creates formatted Google Docs with a Brief tab + Script tabs.

## Setup (5 minutes)

### 1. Download the extension

```
git clone https://github.com/adrianshto/claude-to-google-docs.git
```

Or click **Code > Download ZIP** on GitHub and unzip it.

### 2. Load in Chrome

1. Open Chrome and go to `chrome://extensions`
2. Enable **Developer mode** (toggle in the top right)
3. Click **Load unpacked**
4. Select the folder you just downloaded/cloned
5. The extension icon should appear in your toolbar — pin it for easy access

### 3. First use

1. Go to [claude.ai](https://claude.ai) and open a conversation that has ad copy artifacts
2. Click the extension icon
3. It will detect all artifacts in the conversation
4. Fill in the Brief form (fields are saved between uses)
5. Select which scripts to include
6. Click **Create Google Doc**
7. A Google sign-in popup will appear the first time — sign in and allow access
8. Your doc will be created with a Brief tab + one Script tab per artifact
9. The doc link (with title) is auto-copied to your clipboard

## What it does

- Reads artifacts from your current Claude.ai conversation
- Creates a Google Doc with document tabs:
  - **Brief** tab with all your metadata fields (CTA, Headline, Problems, etc.)
  - **Script 1, 2, 3...** tabs with the ad copy content
- Sets the doc to "anyone with the link can edit"
- Copies the title + link to your clipboard
- Remembers your Brief form values for next time

## Notes

- You must be on a `claude.ai/chat/...` page for it to work
- You need to be added as a test user on the Google Cloud project (ask Adrian)
- The Google sign-in popup only shows up the first time
