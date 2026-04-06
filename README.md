# Rabbit Hole Mapper — Chrome Extension

A browser extension that passively tracks your browsing sessions and uses Local AI (via Ollama) to generate a visual knowledge map of how your topics connect.

---

## Folder Structure

```
rabbit-hole-mapper/
├── manifest.json          # Extension config (Manifest V3)
├── background.js          # Service worker — tracks tabs, manages sessions
├── sidepanel.html         # Side panel UI
├── sidepanel.css          # Styles
├── sidepanel.js           # Side panel logic
├── generate_icons.py      # Run once to create placeholder icons
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

---

## Setup

### 1. Generate placeholder icons

```bash
cd rabbit-hole-mapper
python3 generate_icons.py
```

This creates the `icons/` folder with simple purple placeholder icons.
Replace them with your own artwork later.

### 2. Load in Chrome

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select the `rabbit-hole-mapper/` folder

The extension icon will appear in your toolbar.

### 3. Setup Ollama (The Brain)

This extension requires Ollama to process the AI requests locally.
1. Download Ollama from [ollama.com](https://ollama.com).
2. Open your terminal and pull a lightweight model:
   `ollama pull phi3`
3. **CRITICAL STEP:** You must run Ollama with CORS permissions enabled so Chrome can talk to it. Run this in your terminal:
   - **Windows:** `$env:OLLAMA_ORIGINS="*"; ollama serve`
   - **Mac/Linux:** `OLLAMA_ORIGINS="*" ollama serve`

---

## How to use

1. **Open the side panel** by clicking the extension icon
2. **Browse normally** — every page you visit is logged automatically
3. Once you have 3+ pages, click **Map my rabbit hole →**
4. The local AI analyzes your session and generates:
   - A visual knowledge graph
   - A narrative summary of your intellectual journey
   - "What to learn next" recommendations
5. Click **Save session** to archive it to your history

---

## How it works

| File | Role |
|------|------|
| `background.js` | Service worker. Listens to `chrome.tabs.onUpdated`, deduplicates URLs, stores sessions in `chrome.storage.local`, relays updates to the panel |
| `sidepanel.js` | All UI logic — renders visit list, calls the Claude API, draws the canvas mind map, handles tabs/history/settings |
| `sidepanel.html/css` | The panel UI with a dark academic-psychedelic aesthetic |

**Data flow:**
```
Browser tab loads → background.js records visit → chrome.storage.local
→ sidepanel.js reads storage → user clicks Map → Ollama Local API call
→ JSON response → canvas mind map + summary rendered
```

---

## Customisation tips

### Filtering domains
Edit `IGNORED_DOMAINS` in `background.js` to skip sites you don't want tracked (e.g. your email, social media).

### Model
Change the model directly in the extension's Settings menu. We recommend `phi3` for speed and accuracy, or `mistral` for complex mapping. If you have limited RAM, try `tinyllama`.

### Session cap
Sessions are capped at 50 in history. Change the `50` in `background.js` `SAVE_SESSION` handler.

### Colours
Edit the `PALETTE` array in `sidepanel.js` to change the node colours in the mind map.

---

## Permissions explained

| Permission | Why |
|------------|-----|
| `tabs` | To read page URLs and titles as you browse |
| `storage` | To save sessions and your API key locally |
| `sidePanel` | To render the UI in Chrome's side panel |
| `activeTab` | To access the current tab info |
| http://localhost:11434/* | To communicate with your local Ollama server |

Your data **never** leaves your device. Everything is processed entirely locally on your own hardware.

---

## Next steps / ideas

- [ ] Auto-suggest mapping after 10+ pages
- [ ] Export mind map as PNG or JSON
- [ ] Cross-session connection detection ("this links to your session from last week")
- [ ] Ignore list UI for domains you never want tracked
- [ ] Keyboard shortcut to open side panel
- [ ] Firefox support (needs Manifest V2 tweaks)
