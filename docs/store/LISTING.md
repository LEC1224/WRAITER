# WRAITER — Store listing draft

Copy the customer-facing fields below into the English (United States) listing. The reviewer notes and owner checklist are separate from the product description.

## Name

WRAITER

## Short description

Write and revise your stories with chapters, local documents and optional AI help you control.

## Description

AI assistance is optional and requires your own compatible AI account/helper, API access, or a separately downloaded local engine and model. Provider subscriptions, usage limits and charges apply; WRAITER includes no AI credits. Git is needed only for optional version checkpoints. Writing, ordinary saving, recovery and export work without an AI account or Git.

WRAITER is a desktop writing app for keeping your manuscript, chapters and revision tools together. Start with your own words, then ask for help when you want it.

Organize several manuscripts in tabs. Format passages, add private notes and comments, find and replace across chapters, and use focus mode when you want room to write. Save local WRAITER documents, work with Word and LibreOffice formats, and export PDF or EPUB for sharing.

When you connect AI, WRAITER uses live generative AI to offer continuations, alternative phrasings, translations, corrections and proofreading. Compare suggestions before accepting them, or ask the project assistant about your writing. Accepted edits can be undone. AI output can be wrong; you decide what belongs in your manuscript.

Choose Codex, Claude Code, API connections or local models. Give the assistant your writing-voice instructions and enabled references. Cloud requests send the relevant writing to your chosen provider. Private notes and passage comments are excluded from AI prompts, and assistant chats are excluded from manuscript exports.

The application stores manuscripts, preferences, conversations and recovery history on your computer. Using the optional Cloud library also stores an encrypted cloud copy. Save important drafts as named files and keep your own backups. Help → Privacy and AI data explains processing, and Help → Report an AI concern provides a way to contact the publisher about inappropriate output.

WRAITER is free to download. AI subscriptions and credits are separate. WRAITER supports basic text revisions, plain-text footnotes and endnotes, and page headers. It may simplify complex Word or LibreOffice formatting, fields and advanced page layouts. Review the compatibility notice and keep your originals. This package supports Windows desktop on x64 Intel and AMD computers.

## Features

- Chapters, manuscript tabs, word counts and focus mode.
- Rich text formatting, images, links, tables and document layouts.
- Whole-manuscript find/replace and private passage comments.
- Tracked text review, footnotes/endnotes, named styles, templates and bookmarks.
- Saved page setup, PDF print preview and remembered export settings with Reset to defaults.
- Local recovery and editing history; optional Git version checkpoints.
- WRAITER, DOCX, ODT, Markdown, text and HTML documents; PDF/EPUB export.
- Optional AI continuations, rephrasing, translation, correction and proofreading.
- Optional AI grammar underlines with hover explanations and right-click corrections.
- Project assistant with writing-voice instructions and enabled references.
- AI off by default, suggestion previews, cancellation and undo.

## Search terms

writing; manuscript; novel; chapters; proofreading; text editor; AI writing

## Contact fields

| Field | Value |
| --- | --- |
| Publisher | LEC1224 |
| Support email | carl.1224@outlook.com |
| Product website | https://github.com/LEC1224 |
| Support URL | https://github.com/LEC1224/WRAITER/issues |
| Privacy URL | https://github.com/LEC1224/WRAITER/blob/main/docs/PRIVACY.md — published and verified publicly accessible on 15 October 2026 |

## Screenshots and captions

All screenshots show the actual packaged Store runtime with synthetic sample prose and no simulated AI results. Images are 1600 × 1000 PNG files. Upload them in this order:

| File | Caption |
| --- | --- |
| [images/01-writing.png](images/01-writing.png) | Keep chapters, formatting and your manuscript together. Write with AI turned off whenever you choose. |
| [images/02-notes-and-voice.png](images/02-notes-and-voice.png) | Keep private notes separate from the writing-voice instructions you share with your selected AI. |
| [images/03-optional-ai.png](images/03-optional-ai.png) | Connect your own AI account and review what information is shared before enabling assistance. |
| [images/04-privacy.png](images/04-privacy.png) | Read the privacy policy inside WRAITER and contact the publisher about AI-content concerns. |
| [images/05-commands.png](images/05-commands.png) | Find a writing command or jump to a Settings section from the manuscript. |
| [images/06-settings.png](images/06-settings.png) | Search preferences or browse settings for your workspace, writing tools and AI connections. |

Use [images/AppTile300.png](images/AppTile300.png) as the optional 300 × 300 app tile. The package also contains correctly sized WRAITER logos. [Microsoft image requirements](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images).

## What's new

WRAITER 0.22.0 — new since 0.20.0

- Edit drafts side by side in resizable panes. Drag formatted text between them and restore your layout on restart.
- Search the Git history map by passage, inspect edits and merge branches manually or with AI.
- Upload drafts to an optional 1 GB encrypted cloud library. Edit in a desktop or mobile browser, recover offline edits and download drafts with their histories as a ZIP. WRAITER also runs on macOS and Linux.
- Offline grammar adds Swedish rules and an English neural model (optional in browsers). Check spelling in 15 languages, compare verb tenses in chapter review and save words and grammar exceptions to your dictionary.
- Opt-in AI proofreading checks every chapter, visible text first. Hover over a hint for an explanation or right-click for a correction.
- Find commands with Ctrl+Shift+P. Search Settings, keep unsaved changes and hide unused AI models or the word goal.
- Rename, duplicate or delete chapters in the outline. Save, export or open a file’s folder from its tab.
- Reload external edits or locate moved files. Failed autosaves retry once. Replace All is faster across chapters.
- Use a grid to size tables and merge or split cells. Pin text and highlight colors. Highlights stay readable in exports.
- Exports remember settings, offer a reset and show save, copy or print options by format. Copy rich text for DeviantArt Literature.
- Report bugs or request features in the app, with optional logs and crash reports.

## Notes for certification — private reviewer field

WRAITER is an English-language Electron desktop writing app, version 0.22.0, MSIX version 1.22.0.0. Ordinary writing, named saves, recovery, editing history, import, export and offline grammar work without an account. The optional WRAITER Cloud library requires a separate account and stores encrypted manuscript copies. The desktop editor can be reviewed offline using synthetic text. There are no in-app purchases.

Basic test:

1. Launch WRAITER. Choose Set up later, then End walkthrough in the writing walkthrough. This leaves AI off.
2. Type a short sample, use File → Save to create a `.wraiter` file, close and reopen the app, and verify the text. Try another chapter, text formatting, find/replace and undo.
3. Open ordinary sample DOCX/ODT files and use File → Export for PDF or EPUB. Change export settings, close/reopen the popup and confirm they are remembered. Reset to defaults restores the starting choices. Advanced office features may be simplified; the import compatibility notice explains this.
4. Open a `.wraiter` file through Windows. The manifest declares the association, but the user's default-app choice is respected.
5. Open Help → Privacy and AI data and Help → Report an AI concern. Reporting opens the user's email app or an unsent public issue form, without including the manuscript.
6. Open Settings, search for “word goal” and follow the result. Change the value, press Escape, choose to keep editing and apply it. Open the command drawer with Ctrl+Shift+P and find a writing command.

Optional AI testing without a cloud login: open Settings → Local models, obtain the official Ollama engine if needed, download a small supported model such as `llama3.2:1b`, and assign it to Autocomplete in AI connections. Enable AI, put the cursor after a short synthetic sentence and choose Suggest/Tab. Accept/dismiss the preview and use Undo. Engine/model downloads require internet access, disk space and suitable hardware; they enhance the disclosed writing assistance and do not install a publisher service. Cloud helpers are optional alternatives, installed using their official external guides. Account eligibility and usage limits belong to the selected provider.

Git is required only for version checkpoints and the checkpoint tree. It is not bundled. Ordinary saving, recovery and persistent undo/editing history still work when Git is absent.

Live generative AI is present when users enable a provider. Metadata and setup disclose it and the data-sharing implications. Reporting goes to carl.1224@outlook.com; the publisher investigates reports. The app has no public manuscript feed or user-to-user sharing service. Please review provider-dependent behavior and contact us if cloud demo access is required rather than using a reviewer's own account allowance.

The installation is a self-contained x64 MSIX. Only the `runFullTrust` restricted capability is requested. It enables the existing desktop editor's native file dialogs and document access, Electron PDF printing, and launching user-selected writing-AI helpers/local engines. It does not request elevation, install a driver/service, force a default app or modify the user's Windows security settings. Documents and app-private settings are written to user storage, not the package directory. Windows owns installation, updates and removal.

## Capability justification — if Partner Center asks

WRAITER is an Electron/Win32 desktop editor packaged as MSIX. runFullTrust is required to run the app, open/save user-selected documents, import/export, print PDFs, and launch optional AI helpers, local inference and Git. It runs with normal user permissions and does not request administrator elevation or install drivers or Windows services.

Keep this capability in the manifest: it is required for the packaged full-trust desktop executable. It does not grant administrator rights. [Microsoft capability guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/app-capability-declarations).

## Owner review before submission

- The privacy URL is published and verified publicly accessible. Enter it and the actual support/contact fields above.
- Use Base price **Free**, check all market overrides and leave paid price schedules unset. Confirm accurate age ratings, live-AI disclosure and account verification. Payout/tax setup is deferred until paid sales.
- Review the current Partner Center draft and select the new 0.22.0 / 1.22.0.0 package. The 4 November status recorded 0.17.0 live and a draft for 0.20.2.
- Check that reviewer steps match the current UI and that a genuine AI route is testable on a clean PC. Provide approved test access if requested.
- For a limited Store installation test, distribute the update to a tester group through a package flight. [Store handoff](../MICROSOFT-STORE.md)
- Source and listing assets accompany the GitHub 0.22.0 release. Partner Center handles submission separately.
