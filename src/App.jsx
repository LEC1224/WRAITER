import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { version as appVersion } from '../package.json';
import { Feather, Plus, Search, ChevronDown, ChevronRight, ArrowLeft, ArrowUp, ArrowDown, ArrowUpRight, Check, X, Minus, Maximize2, PanelLeftClose, PanelLeftOpen, PanelRightClose, FileCheck2, Settings2, FileText, FolderOpen, Download, Save, Copy, MoreHorizontal, Bold, Italic, Underline, RemoveFormatting, AlignLeft, AlignCenter, AlignRight, List, ListOrdered, Quote, Image, Table2, Link2, Undo2, Redo2, Sparkles, WandSparkles, BookOpen, BookMarked, MessageSquare, Send, CircleStop, RotateCcw, CheckCheck, Sun, Moon, Contrast, Focus, Clock3, History, Trash2, FilePlus2, Keyboard, ShieldCheck, Circle, CheckCircle2, LoaderCircle, ExternalLink, SlidersHorizontal, PenLine, GripVertical, Info, Eye, Laptop, ChevronUp, Target } from 'lucide-react';
import { extensions } from './Editor.jsx';
import DocumentPane from './DocumentPane.jsx';
import MultitaskWorkspace from './MultitaskWorkspace.jsx';
import { normalizePanes, placePane, reconcilePanes } from './multitask.js';
import { createPaneTextDrag } from './pane-text-drag.js';
import { ghostKey, searchKey } from './extensions.js';
import { newProject, uid, blankContent, wordCount, contentWordCount, rememberContentWordCount, projectWords, snapshot } from './document.js';
import { revisionTransaction, proposalChangesStructure } from './revisions.js';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, Selection, NodeSelection } from '@tiptap/pm/state';
import { getSchema } from '@tiptap/core';
import { findManuscriptMatches, replaceManuscriptMatches } from './search.js';
import SearchPanel from './SearchPanel.jsx';
import CommentsPanel from './CommentsPanel.jsx';
import { reconcileCommentChapters } from './comments.js';
import FormatPainter from './FormatPainter.jsx';
import { captureFormatting, pasteFormatting } from './format-painter.js';
import Settings from './Settings.jsx';
import CloudLibrary from './CloudLibrary.jsx';
import SuggestionDialog from './SuggestionDialog.jsx';
import MobileWritingBar from './MobileWritingBar.jsx';
import WritingMenu from './WritingMenu.jsx';
import { useLoggedSurface, reportError, reportTabSwitch } from './diagnostics.js';
import { SetupWizard } from './Onboarding.jsx';
import Privacy, { ReportAI } from './Privacy.jsx';
import WritingWalkthrough, { useWritingWalkthrough } from './WritingWalkthrough.jsx';
import { tutorialProject } from './tutorial.js';
import { macKeyboard, DEFAULT_HOTKEYS, shortcutFromEvent, formatShortcut, appendedDuringRequest } from './hotkeys.js';
import { LANGUAGES, languageName } from './languages.js';
import FontPicker from './FontPicker.jsx';
import HighlightPicker from './HighlightPicker.jsx';
import ColourPicker from './ColourPicker.jsx';
import ExportDialog from './ExportDialog.jsx';
import HistoryPanel from './HistoryPanel.jsx';
import CheckpointGraph from './CheckpointGraph.jsx';
import { CheckpointPreview } from './CheckpointEdits.jsx';
import BranchMergeDialog from './BranchMergeDialog.jsx';
import AssistantChanges from './AssistantChanges.jsx';
import { assistantChangeSummary, assistantEditState, revertAssistantEntry } from './editorial-report.js';
import { documentLayout, LAYOUTS } from './layouts.js';
import { useWorkspaceLayout } from './useWorkspaceLayout.js';
import { normalizeHistoryProject, loadDocumentHistory, recordTransaction, recordProjectChange, applyHistory, historyStatus } from './history.js';
import { applyAgentResult, rebaseAgentResult } from './agent-edits.js';
import RephraseOptions from './RephraseOptions.jsx';
import { insertPageBreak } from './pagination.js';
import { hasFileTransfer, transferFiles, insertPickedImage, insertDroppedImages } from './image-import.js';
import { selectedImage, applyImageProperties } from './images.js';
import ImageProperties from './ImageProperties.jsx';
import TableTools from './TableTools.jsx';
import NoteDialog from './NoteDialog.jsx';
import PageSetupDialog from './PageSetupDialog.jsx';
import { captureNoteTarget, captureNoteAt, applyNote, removeNote } from './notes.js';
import ChapterOutline from './ChapterOutline.jsx';
import { duplicateChapter, MAX_CHAPTERS } from './chapter-actions.js';
import BookmarksPanel from './BookmarksPanel.jsx';
import TemplatesDialog from './TemplatesDialog.jsx';
import CaseMenu from './CaseMenu.jsx';
import ProjectTabs from './ProjectTabs.jsx';
import GoToParagraph from './GoToParagraph.jsx';
import { paragraphLocations } from './navigation.js';
import { chapterSplitPlan, splitChapterAtCursor } from './chapter-split.js';
import { DOCUMENT_EXTENSIONS, IMAGE_EXTENSIONS, ZOOM_LEVELS, extensionOf, moveItem, nextZoom, captureReadingAnchor, restoreReadingAnchor, revealEditorSelection } from './document-ux.js';
import ProofreadingDialog from './ProofreadingDialog.jsx';
import TrackedReview from './TrackedReview.jsx';
import DocumentNotes from './DocumentNotes.jsx';
import { projectChanges, reviewProjectChanges } from './review-changes.js';
import { captureParagraphLayout } from './paragraph-layout.js';
import { trackModeKey, suggestText } from './tracked-editor.js';
import Thesaurus from './Thesaurus.jsx';
import LocalGrammarDialog from './LocalGrammarDialog.jsx';
import PersonalDictionary from './PersonalDictionary.jsx';
import useInlineGrammar from './useInlineGrammar.js';
import AIGrammarHints from './AIGrammarHints.jsx';
import { aiHintKind, grammarCorrectionTransaction, grammarHintForMenu, grammarMenuPreview, ignoredAIGrammarHint } from './ai-grammar.js';
import { grammarKey, localGrammarHintForMenu } from './local-grammar.js';
import { addPersonalWord } from './offline-grammar-client.js';
import { addGrammarException } from './personal-grammar-exceptions.js';
import StatisticsDialog from './StatisticsDialog.jsx';
import NamedStyles from './NamedStyles.jsx';
import TabStops from './TabStops.jsx';
import { applyNamedStyle, clearNamedStyles } from './named-styles.js';
import { applyProofreadingFixes } from './proofreading.js';
import { MAX_CHATS, MAX_CHAT_MESSAGES, activeChat as getActiveChat, adoptChatMessages, chatTitle, normalizeProjectChats, persistedChat, withActiveChat, withChatMessage, withChatMessages, withNewChat } from './chats.js';

const schema = getSchema(extensions);
const DEFAULTS = { pageMode: 'continuous', showRowNumbers: false, showPageNumbers: false, showParagraphNumbers: false, theme: 'paper', font: 'Cambria', fontSize: 16, lineHeight: 1.5, measure: 720, zoom: 100, predictionWords: 35, contextWords: 2000, tokenCap: 512, temperature: 0.7, allowReasoning: false, ollamaMode: 'auto', goal: 500, spellcheck: true, language: 'en-US', nativeLanguage: '', provider: 'codex', baseUrl: '', model: '', enabled: false, continuous: false, hotkeys: DEFAULT_HOTKEYS };
const providerNames = { local: 'Local models', ollama: 'Ollama', openai: 'OpenAI', compatible: 'Compatible API / xAI', anthropic: 'Claude API', codex: 'Codex', claude: 'Claude Code' };
const errorText = error => { reportError('app.operation', error); return String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); };

const SIDE_PANELS = [
  { id: 'assist', title: 'Writing assistant', icon: Sparkles },
  { id: 'references', title: 'Reference library', icon: BookMarked },
  { id: 'notes', title: 'Notes & voice', icon: PenLine },
  { id: 'comments', title: 'Comments', icon: MessageSquare },
  { id: 'review', title: 'Review edits', icon: FileCheck2 },
  { id: 'history', title: 'Revision history', icon: History }
];

const editorModifier = macKeyboard ? 'Meta' : 'Ctrl';
function IconButton({ icon: Icon, title, hint, shortcut, active, className = '', children, ...props }) {
  return <button type="button" aria-label={title} title={shortcutHint(hint || title, shortcut)}
    aria-keyshortcuts={shortcut ? shortcut.replace(/\bCtrl\b/g, 'Control') : undefined}
    aria-pressed={typeof active === 'boolean' ? active : undefined}
    className={`icon-button ${active ? 'active' : ''} ${className}`} {...props}><Icon size={17} strokeWidth={1.7} />{children}</button>;
}
function shortcutHint(text, shortcut) {
  return shortcut ? `${text} (${formatShortcut(shortcut)})` : text;
}

function FontSizeInput({ value, onApply, label = 'Font size in points', className = 'font-size-select' }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return <input className={className} type="number" aria-label={label} title="Font size (points)" min="6" max="96" step="0.5" value={draft} onChange={e => setDraft(e.target.value)} onBlur={() => { const size = Number(draft); if (size >= 6 && size <= 96) onApply(size); else setDraft(String(value)); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />;
}
function Modal({ title, subtitle, children, onClose, wide = false, className = '' }) {
  const ref = useRef(), closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const visible = element => element.getClientRects().length > 0;
    const firstVisible = selector => [...ref.current.querySelectorAll(selector)].find(visible);
    const field = firstVisible('[data-initial-focus]') || firstVisible('input:not(:disabled):not([type="hidden"]),select:not(:disabled),textarea:not(:disabled)');
    (field || firstVisible('button:not(:disabled)'))?.focus();
    if (field?.hasAttribute('data-autoselect')) field.select();
    const handler = event => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') closeRef.current();
      if (event.key === 'Tab') {
        const items = [...ref.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]:not([tabindex="-1"]),[tabindex="0"]')].filter(item => item.tabIndex >= 0 && visible(item));
        const first = items[0], last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('keydown', handler);
      // Native DOM focus can reset a blurred contenteditable cursor to its
      // beginning. The editor view restores its existing selection safely.
      if (previous?.editor && !previous.editor.isDestroyed) previous.editor.view.focus();
      else previous?.focus?.({ preventScroll: true });
    };
  }, []);
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section ref={ref} className={`modal ${wide ? 'wide' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={title}>
    <div className="modal-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><IconButton icon={X} title="Close dialog" onClick={onClose} /></div>{children}
  </section></div>;
}

export default function App({ ContextMenu }) {
  const api = window.wraiter;
  const isWeb = api?.platform === 'web';
  const [workspace, setWorkspace] = useState({ tabs: [], activeId: null }), [switching, setSwitching] = useState(false), [savingNamed, setSavingNamed] = useState(false);
  const [pendingTabCommand, setPendingTabCommand] = useState(null), [openingTab, setOpeningTab] = useState(null);
  const [draggingTab, setDraggingTab] = useState(null);
  const paneActions = useRef({});
  const paneTextDrag = useRef(null);
  if (!paneTextDrag.current) paneTextDrag.current = createPaneTextDrag();
  useEffect(() => () => paneTextDrag.current.clear(), []);
  const locallySavedProjects = useRef(new Map());
  const pendingDocumentSaves = useRef(new WeakMap());
  const tourRef = useRef(null);
  const [bootAttempt, setBootAttempt] = useState(0), [bootError, setBootError] = useState('');
  const [booted, setBooted] = useState(false), externalOpening = useRef(false), externalBlocked = useRef(true);
  const workspaceRef = useRef(workspace), tabCache = useRef(new Map()), warmTabs = useRef(new Map()), transition = useRef(null), namedSave = useRef(false), namedSaveCompletion = useRef(Promise.resolve()), restoreScroll = useRef(null), chatScrollRef = useRef(null);
  workspaceRef.current = workspace;
  const [project, setProject] = useState(null), [prefs, setPrefs] = useState(DEFAULTS), [activeId, setActiveId] = useState(null);
  const [path, setPath] = useState(null), [saveState, setSaveState] = useState('saved'), [saveError, setSaveError] = useState('');
  const [sourceStatus, setSourceStatus] = useState(null);
  // Sidebar selection belongs to the workspace; its contents follow the active
  // document. Restoring a tab must not close or replace the chosen sidebar.
  const { panel, setPanel, leftOpen, setLeftOpen, focus, setFocus, historyTab, setHistoryTab,
    panes, setPanes, panesRef, paneSnapshots, paneEditors, restoreLayout, capturePaneViews } = useWorkspaceLayout(api, booted);
  const [modal, setModal] = useState(null), [toast, setToast] = useState(''), [epoch, setEpoch] = useState(0);
  const [mobileTools, setMobileTools] = useState(false);
  const desktopPanels = useRef({ leftOpen: true, panel: null }), currentPanels = useRef({ leftOpen, panel });
  currentPanels.current = { leftOpen, panel };
  useEffect(() => {
    if (!isWeb) return;
    const mobile = window.matchMedia('(max-width: 760px)');
    const compact = () => {
      if (mobile.matches) {
        // Mobile drawers temporarily replace desktop panels. Keep the writer's
        // desktop choices so resizing back restores open and closed panels.
        desktopPanels.current = currentPanels.current;
        setLeftOpen(false); setPanel(null);
      } else {
        setLeftOpen(desktopPanels.current.leftOpen); setPanel(desktopPanels.current.panel);
      }
      setMobileTools(false);
    };
    mobile.addEventListener('change', compact);
    return () => mobile.removeEventListener('change', compact);
  }, []);
  externalBlocked.current = !booted || Boolean(modal);
  const [editor, setEditor] = useState(null), [, refreshToolbar] = useState(0);
  const [tracking, setTracking] = useState(false), [activeRevision, setActiveRevision] = useState(null), [trackingIssue, setTrackingIssue] = useState('');
  const [query, setQuery] = useState(''), [replacement, setReplacement] = useState(''), [searchOpen, setSearchOpen] = useState(false);
  const [searchScope, setSearchScope] = useState('manuscript'), [searchOptions, setSearchOptions] = useState({ caseSensitive: false, wholeWord: false }), [activeSearchId, setActiveSearchId] = useState(null);
  const [searchFocus, setSearchFocus] = useState(0), restoreFocus = useRef(true);
  const tabReordering = useRef(false), [reorderingTabs, setReorderingTabs] = useState(false), zoomWork = useRef(Promise.resolve()), zoomWanted = useRef(null);
  const droppedQueue = useRef([]), droppedOpening = useRef(false), dropOutcomes = useRef([]);
  const [formatting, setFormatting] = useState(null), [activeCommentId, setActiveCommentId] = useState(null), [commentFocus, setCommentFocus] = useState(0);
  const editorMenuRef = useRef(null);
  const [assistantFocus, setAssistantFocus] = useState(0);
  useEffect(() => { if (assistantFocus) document.querySelector('[aria-label="Ask the writing assistant"]')?.focus(); }, [assistantFocus]);
  const [busy, setBusy] = useState(null), [proposal, setProposal] = useState(null), [ghost, setGhost] = useState(null), [aiError, setAiError] = useState('');
  const [continuationNotices, setContinuationNotices] = useState([]);
  const aiGrammarRef = useRef(null);
  const [instruction, setInstruction] = useState(''), [messages, setMessages] = useState([]), [renameId, setRenameId] = useState(null), [recents, setRecents] = useState([]);
  const projectRef = useRef(project), editorRef = useRef(editor), prefsRef = useRef(prefs), requestRef = useRef(null), autosaveTimer = useRef(null), continuousTimer = useRef(null), rejected = useRef([]), lastRequest = useRef(null), pendingSave = useRef(Promise.resolve()), nativeEncodings = useRef(new WeakMap()), opening = useRef(false), cancellation = useRef(Promise.resolve());
  const sessionStart = useRef(null), [sessionWords, setSessionWords] = useState(0);
  const [fonts, setFonts] = useState(null), [gitHistory, setGitHistory] = useState({ available: true, entries: [] });
  const fontRequest = useRef(null);
  const gitHistoryRequest = useRef(0), historyMapView = useRef(null);
  const [localProgress, setLocalProgress] = useState(null);
  const [journal, setJournal] = useState(null), [binding, setBinding] = useState(null), [agentActivity, setAgentActivity] = useState([]);
  const historyRef = useRef(null), bindingRef = useRef(null), persistedHistory = useRef(new Map()), submittedHistory = useRef(new Map()), restoreSelection = useRef(null), revealRestoredCaret = useRef(false), historyLoadError = useRef('');
  bindingRef.current = binding;
  const documentLanguage = project?.language || prefs.language;
  const proposalRef = useRef(null); proposalRef.current = proposal;
  projectRef.current = project; editorRef.current = editor; prefsRef.current = prefs;
  const chapter = project?.chapters.find(c => c.id === activeId) || project?.chapters[0];
  const trackedChanges = useMemo(() => project ? projectChanges(project, schema) : [], [project?.chapters]);
  useEffect(() => { api?.reviewMenuState?.({ tracking, blocked: !!modal || !!busy || switching || savingNamed }); }, [tracking, !!modal, !!busy, switching, savingNamed]);
  const chatSessions = [...(project?.chats || [])].sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  const notify = useCallback(message => setToast(message), []);
  useLoggedSurface('dialog', modal?.type);
  useLoggedSurface('panel', booted && !focus ? panel : null);
  useLoggedSurface('panel', booted && !focus && leftOpen ? 'manuscript-sidebar' : null);
  useLoggedSurface('panel', booted && searchOpen ? 'search' : null);
  useLoggedSurface('view', booted && focus ? 'focus' : null);
  const canImportImages = current => current === editorRef.current && !current?.isDestroyed && !transition.current && !namedSave.current && !requestRef.current && !externalBlocked.current;
  useEffect(() => {
    const preventFileNavigation = event => {
      if (event.defaultPrevented || !hasFileTransfer(event.dataTransfer)) return;
      event.preventDefault();
      if (event.type === 'drop') notify('Drop images onto the manuscript page, documents anywhere in WRAITER, or text references into the Reference library.');
    };
    document.addEventListener('dragover', preventFileNavigation);
    document.addEventListener('drop', preventFileNavigation);
    return () => { document.removeEventListener('dragover', preventFileNavigation); document.removeEventListener('drop', preventFileNavigation); };
  }, [notify]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 6500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { document.documentElement.dataset.theme = prefs.theme; }, [prefs.theme]);
  useEffect(() => { document.title = project ? `${project.title} — WRAITER` : 'WRAITER'; }, [project?.title]);
  useEffect(() => { if (documentLanguage) api?.setDocumentLanguage(documentLanguage).catch(error => notify(errorText(error))); }, [documentLanguage]);
  useEffect(() => api?.onLocalProgress(setLocalProgress), []);
  function loadFonts() {
    if (!fontRequest.current) fontRequest.current = api.listFonts().then(setFonts, () => setFonts([]));
  }
  useEffect(() => { if (panel === 'history' && project) loadGitHistory(); }, [panel, project?.id, workspace.activeId]);
  useEffect(() => { document.getElementById(`project-tab-${workspace.activeId}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [workspace.activeId, focus]);
  useEffect(() => {
    if (panel !== 'assist' || (!messages.length && !agentActivity.length && !busy)) return;
    const frame = requestAnimationFrame(() => { const body = chatScrollRef.current; if (body) body.scrollTop = body.scrollHeight; });
    return () => cancelAnimationFrame(frame);
  }, [panel, workspace.activeId, project?.activeChatId, messages.length, agentActivity.length, busy]);

  useEffect(() => {
    if (!api) return;
    api.boot().then(async result => {
      prefsRef.current = { ...DEFAULTS, ...result.prefs }; setPrefs(prefsRef.current);
      await restoreLayout(result, project => normalizeHistoryProject(project, schema));
      // Hydrate visible documents once at startup, before mouse interaction.
      // A click between resident panes must never load or replay a journal.
      for (const [id, resident] of paneSnapshots.current) {
        const restored = await loadDocumentHistory(resident.project, api, schema).catch(() => null);
        if (!restored || restored.requiresJournalReset) continue;
        persistedHistory.current.set(resident.project.id, restored.totalEvents || 0);
        paneSnapshots.current.set(id, { ...resident, project: restored.project, history: restored.journal, saveState: 'saved' });
      }
      await installWorkspace(result);
      setRecents(result.prefs.recent || []);
      if (result.warning) notify(result.warning);
      if (result.prefs.tutorialSession) tourRef.current?.restore(result.prefs.tutorialSession);
      if (!result.prefs.setupComplete) setModal({ type: 'setup' });
      else if (!result.prefs.tutorialComplete && !result.prefs.tutorialSession) setModal({ type: 'tutorial' });
      setBooted(true);
    }).catch(error => setBootError(errorText(error)));
  }, [bootAttempt]);

  useEffect(() => {
    if (!booted || modal || switching || savingNamed || !api?.externalFilesReady) return;
    api.externalFilesReady().then(() => actionRef.current.openExternalFiles()).catch(error => notify(errorText(error)));
  }, [booted, modal, switching, savingNamed]);
  useEffect(() => {
    if (!booted || !path || switching || savingNamed || !api?.documentFileStatus) return;
    const tabId = workspace.activeId, projectId = projectRef.current?.id;
    let cancelled = false, checking = false;
    const check = async (force = false) => {
      if (checking || document.hidden || transition.current || namedSave.current) return;
      checking = true;
      try {
        const status = await api.documentFileStatus(tabId, projectId, force);
        if (!cancelled) setSourceStatus({ ...status, tabId });
      } catch { /* A closing or switching tab has no status to display. */ }
      finally { checking = false; }
    };
    const focus = () => { void check(true); };
    const timer = setInterval(() => { void check(); }, 5000);
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    void check(true);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', focus); };
  }, [booted, workspace.activeId, path, switching, savingNamed, saveError]);

  function publishHistory(next) {
    historyRef.current = next; setJournal(next);
    if (historyLoadError.current) return;
    const id = next.projectId, durable = persistedHistory.current.get(id) || 0;
    const writing = submittedHistory.current.get(id) || { through: durable };
    const from = Math.max(durable, writing.through);
    if (from >= next.events.length) return;
    // Submit every keystroke immediately. Earlier IPC calls already carry
    // their own events, even if the disk has not acknowledged those writes.
    writing.through = next.events.length; submittedHistory.current.set(id, writing);
    api.appendEditHistory(id, next.events.slice(from)).then(result => {
      if (submittedHistory.current.get(id) !== writing) return;
      persistedHistory.current.set(id, Math.max(result.sequence, persistedHistory.current.get(id) || 0));
      if (result.sequence >= writing.through) submittedHistory.current.delete(id);
    }).catch(error => {
      if (submittedHistory.current.get(id) !== writing) return;
      // The next edit or snapshot resends from the last confirmed sequence.
      // Ignore late callbacks from this failed batch or a replaced lineage.
      submittedHistory.current.delete(id);
      if (projectRef.current?.id === id) setSaveError(errorText(error));
      notify(errorText(error));
    });
  }
  async function loadHistory(initial) {
    const restored = await loadDocumentHistory(initial, api, schema);
    submittedHistory.current.delete(initial.id);
    historyLoadError.current = '';
    if (restored.requiresJournalReset) {
      try {
        const result = await api.restartEditHistory(restored.project, restored.journal.events[0], restored.reason);
        persistedHistory.current.set(initial.id, result.sequence);
        setModal({ type: 'notice', title: 'Editing history recovered', text: `${restored.warning}\n\nNew edits have a fresh undo history. The previous journal and the current document were preserved at:\n${result.preservedPath}` });
      } catch (error) {
        historyLoadError.current = `The document is open, but editing history could not be repaired: ${errorText(error)}. Saving is paused to preserve the original history.`;
        setSaveError(historyLoadError.current);
        setModal({ type: 'notice', title: 'Editing history needs attention', text: historyLoadError.current });
      }
    } else persistedHistory.current.set(initial.id, restored.totalEvents || 0);
    publishHistory(restored.journal);
    if (restored.recoveredEvents) notify(`Recovered ${restored.recoveredEvents} editing actions from the journal.`);
    return restored;
  }
  async function encodeNative(captured, format = bindingRef.current?.format, capturedBinding = bindingRef.current) {
    if (!format || format === 'wraiter') return null;
    const fidelity = capturedBinding?.format === format ? capturedBinding?.fidelity : undefined;
    const key = JSON.stringify([format, fidelity || null]);
    let cached = nativeEncodings.current.get(captured);
    if (!cached) { cached = new Map(); nativeEncodings.current.set(captured, cached); }
    if (!cached.has(key)) {
      const work = import('./io.js')
        .then(({ exportPayload }) => exportPayload(captured, format, extensions, { nativeSave: true, fidelity }))
        .catch(error => { cached.delete(key); throw error; });
      cached.set(key, work);
    }
    return cached.get(key);
  }
  async function encodeForSave(captured, format, journal, capturedBinding = bindingRef.current, tabId = workspaceRef.current.activeId) {
    try { return await encodeNative(captured, format, capturedBinding); }
    catch (error) {
      // A codec failure must still protect the complete draft and its journal.
      // A null native payload stages recovery without replacing the source.
      await api.autosave(captured, null, journal?.events.slice(persistedHistory.current.get(captured.id) || 0) || [], tabId);
      throw error;
    }
  }

  function queueDocumentSave(operation) {
    const previous = pendingSave.current;
    // The browser adapter orders its own uploads. Give newer writing to local
    // encrypted recovery immediately, even while the first request is in flight.
    const work = isWeb ? operation() : previous.then(operation);
    const settled = work.catch(() => {});
    pendingSave.current = isWeb ? Promise.all([previous, settled]).then(() => {}) : settled;
    return work;
  }

  const saveLocal = useCallback(async () => {
    clearTimeout(autosaveTimer.current);
    if (!projectRef.current || opening.current) return;
    if (historyLoadError.current) { setSaveState('error'); setSaveError(historyLoadError.current); throw new Error(historyLoadError.current); }
    const captured = projectRef.current, tabId = workspaceRef.current.activeId;
    if (pendingDocumentSaves.current.has(captured)) return pendingDocumentSaves.current.get(captured);
    if (locallySavedProjects.current.get(tabId) === captured) return;
    const history = historyRef.current, capturedBinding = bindingRef.current, format = capturedBinding?.format;
    setSaveState('saving');
    const work = queueDocumentSave(async () => api.autosave(captured, await encodeForSave(captured, format, history, capturedBinding, tabId), history?.events.slice(persistedHistory.current.get(captured.id) || 0) || [], tabId)).then(result => {
      locallySavedProjects.current.set(tabId, captured);
      const state = result.recoveryOnly ? 'recovery' : 'saved', error = result.needsReview ? 'Edits are safe in recovery. Use Save to review this file’s format compatibility.' : '';
      const resident = paneSnapshots.current.get(tabId);
      if (resident) paneSnapshots.current.set(tabId, { ...resident, path: result.path, ...('binding' in result ? { binding: result.binding } : {}), ...(resident.project === captured ? { saveState: state, saveError: error } : {}) });
      if (workspaceRef.current.activeId === tabId) {
        if (projectRef.current === captured) { setSaveState(state); setSaveError(error); }
        setPath(result.path);
        if ('binding' in result) { bindingRef.current = result.binding; setBinding(result.binding); }
      }
      return result;
    }).catch(error => {
      const detail = errorText(error), resident = paneSnapshots.current.get(tabId);
      if (resident) paneSnapshots.current.set(tabId, { ...resident, saveState: 'error', saveError: detail });
      if (workspaceRef.current.activeId === tabId) { setSaveState('error'); setSaveError(detail); }
      else notify(`Could not save “${captured.title}”: ${detail}`);
      throw error;
    });
    pendingDocumentSaves.current.set(captured, work);
    work.finally(() => pendingDocumentSaves.current.delete(captured)).catch(() => {});
    return work;
  }, []);
  useEffect(() => isWeb ? api.registerSave?.(() => saveLocal()) : undefined, [saveLocal]);
  useEffect(() => {
    if (!project) return;
    if (sessionStart.current !== null) {
      const written = Math.max(0, projectWords(project) - sessionStart.current);
      if (written !== sessionWords) setSessionWords(written);
    }
    if (locallySavedProjects.current.get(workspaceRef.current.activeId) === project) return;
    // Avoid a second parent render when these displayed values are unchanged.
    if (saveState !== 'pending') setSaveState('pending');
    clearTimeout(autosaveTimer.current);
    const tabId = workspaceRef.current.activeId;
    let active = true;
    const currentDraft = () => active && !opening.current && workspaceRef.current.activeId === tabId && projectRef.current === project;
    autosaveTimer.current = setTimeout(() => saveLocal().catch(() => {
      // A temporary native write failure can clear while the author is reading.
      // Retry this revision once. New edits, tab changes and close own their saves.
      if (!isWeb && currentDraft()) autosaveTimer.current = setTimeout(() => {
        if (currentDraft()) saveLocal().catch(() => {});
      }, 1500);
    }), 650);
    return () => { active = false; clearTimeout(autosaveTimer.current); };
  }, [project, saveLocal]);

  const updateProject = useCallback((update, label) => {
    const before = projectRef.current;
    if (!before || !historyRef.current) return;
    const candidate = { ...before, ...update, updatedAt: new Date().toISOString() };
    const next = reconcileCommentChapters('chapters' in update ? normalizeHistoryProject(candidate, schema) : candidate, schema);
    const description = label || ('layout' in update ? `Layout: ${LAYOUTS[update.layout]?.name || update.layout}` : 'title' in update ? 'Rename document' : 'documentStyle' in update ? 'Document formatting' : 'language' in update ? 'Content language' : 'notes' in update ? 'Edit notes' : 'references' in update ? 'Reference files' : 'style' in update ? 'Writing instructions' : 'chapters' in update ? before.chapters.length < next.chapters.length ? 'Add chapter' : before.chapters.length > next.chapters.length ? 'Delete chapter' : 'Update chapters' : 'Document change');
    try {
      const history = recordProjectChange(historyRef.current, before, next, { label: description });
      next.historySequence = history.sequence; projectRef.current = next; publishHistory(history); setProject(next);
    } catch (error) { notify(errorText(error)); }
  }, []);
  function publishChatProject(next, selectedId = next.activeChatId) {
    projectRef.current = next; setProject(next);
    const selected = (next.chats || []).find(chat => chat.id === selectedId);
    setMessages(selected?.messages || []);
  }
  function selectChat(chatId) {
    const requestInThisTab = requestRef.current && (!requestRef.current.tabId || requestRef.current.tabId === workspaceRef.current.activeId);
    if (requestInThisTab || !projectRef.current || chatId === projectRef.current.activeChatId) return;
    const next = withActiveChat(projectRef.current, chatId);
    if (next === projectRef.current) return;
    const selected = (next.chats || []).find(chat => chat.id === chatId);
    publishChatProject(next, chatId); setAgentActivity([]); setAiError('');
    cacheTab(workspaceRef.current.activeId, { chatId, chat: selected, messages: selected?.messages || [], agentActivity: [] });
  }
  function startNewChat() {
    const requestInThisTab = requestRef.current && (!requestRef.current.tabId || requestRef.current.tabId === workspaceRef.current.activeId);
    if (requestInThisTab || !projectRef.current) return;
    const current = getActiveChat(projectRef.current);
    if (current && !current.messages.length) { setInstruction(''); setAgentActivity([]); setAiError(''); return; }
    const created = withNewChat(projectRef.current);
    if (!created.chat) { notify(`A project can keep up to ${MAX_CHATS} chats.`); return; }
    publishChatProject(created.project, created.chat.id); setInstruction(''); setAgentActivity([]); setAiError('');
    cacheTab(workspaceRef.current.activeId, { projectId: created.project.id, chatId: created.chat.id, chat: created.chat, messages: [], agentActivity: [], unread: false });
  }
  async function updatePrefs(update) {
    const anchor = 'zoom' in update && update.zoom !== prefsRef.current.zoom ? captureReadingAnchor(editorRef.current?.view.dom.closest('.writing-scroll')) : null;
    try { const next = await api.settings(update); prefsRef.current = next; setPrefs(next); if (anchor) { await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); restoreReadingAnchor(anchor); } return next; }
    catch (error) { notify(errorText(error)); throw error; }
  }
  function setDocumentZoom(value) {
    const zoom = Math.max(50, Math.min(200, Number(value)));
    if (!Number.isFinite(zoom)) return;
    zoomWanted.current = zoom;
    zoomWork.current = zoomWork.current.catch(() => {}).then(async () => {
      if (prefsRef.current.zoom === zoom) return;
      await updatePrefs({ zoom });
    }).catch(() => {}).finally(() => { if (zoomWanted.current === zoom) zoomWanted.current = null; });
    return zoomWork.current;
  }
  function stepDocumentZoom(direction) { return setDocumentZoom(nextZoom(zoomWanted.current ?? prefsRef.current.zoom, direction)); }
  const dismiss = useCallback(() => {
    clearTimeout(continuousTimer.current);
    if (requestRef.current) {
      const pending = requestRef.current; requestRef.current = null; cancellation.current = api.cancel().catch(() => {});
      if (pending.mode === 'chat') appendTabMessage(pending.tabId, pending.chatId, { id: uid(), role: 'assistant', text: 'Request cancelled.' });
    }
    setBusy(null); setProposal(null); setGhost(null); setContinuationNotices([]);
    const current = editorRef.current;
    if (current && !current.isDestroyed && ghostKey.getState(current.state)) current.view.dispatch(current.state.tr.setMeta(ghostKey, null));
    return cancellation.current;
  }, []);
  useEffect(() => { setContinuationNotices([]); }, [project?.id, workspace.activeId, activeId]);
  async function saveNamed(copy = false) {
    if (transition.current || namedSave.current) return;
    namedSave.current = true; setSavingNamed(true);
    let finished; namedSaveCompletion.current = new Promise(resolve => { finished = resolve; });
    clearTimeout(autosaveTimer.current);
    if (!isWeb) await pendingSave.current;
    try {
      if (historyLoadError.current) throw new Error(historyLoadError.current);
      const captured = projectRef.current, history = historyRef.current;
      const target = !path || copy ? await api.chooseSaveTarget({ title: captured.title, format: bindingRef.current?.format || 'wraiter', copy }) : null;
      if ((!path || copy) && !target) return;
      const work = queueDocumentSave(async () => api.saveEncoded(captured, await encodeForSave(captured, target?.format || bindingRef.current?.format, history), target ? { token: target.token } : {}, history.events.slice(persistedHistory.current.get(captured.id) || 0)));
      const result = await work;
      if (result?.chooseCopy) { namedSave.current = false; await saveNamed(true); return; }
      if (isWeb && result?.copyId && (projectRef.current !== captured || result.workspace.activeId === captured.id)) {
        // Keep typing in the original while the confirmed copy becomes
        // another tab. Reinstalling the editor would replace its latest text.
        const { workspace: updated } = result.workspace.activeId === captured.id ? result : await api.activateProject(captured.id);
        workspaceRef.current = updated; setWorkspace(updated);
        void saveLocal().catch(() => {});
        notify('Copy saved in a new tab.'); tourRef.current?.emit('saved');
        return;
      }
      if (isWeb && result?.workspace && result?.project) await installWorkspace(result);
      if (result) {
        setPath(result.path); setBinding(result.binding); bindingRef.current = result.binding;
        if (projectRef.current === captured || (isWeb && result.copyId)) { setSaveState('saved'); setSaveError(''); }
        notify(copy ? 'Document saved as a new file.' : 'Document saved.'); tourRef.current?.emit('saved');
      }
    }
    catch (error) { setSaveState('error'); setSaveError(errorText(error)); notify(errorText(error)); }
    finally { namedSave.current = false; setSavingNamed(false); finished(); }
  }
  function cacheTab(id, update) {
    const previous = tabCache.current.get(id) || {};
    const next = { ...previous, ...update };
    tabCache.current.set(id, next);
    return next;
  }
  function appendTabMessage(id, chatId, message) {
    const date = new Date().toISOString(), stamped = { createdAt: date, ...message };
    const previous = tabCache.current.get(id) || {};
    let nextMessages = [...(previous.chatId === chatId ? previous.messages || [] : []), stamped];
    let cachedChat = previous.chat;
    if (workspaceRef.current.activeId === id && projectRef.current) {
      const nextProject = withChatMessage(projectRef.current, chatId, stamped, date);
      const selected = (nextProject.chats || []).find(chat => chat.id === chatId);
      nextMessages = selected?.messages || nextMessages; cachedChat = selected || cachedChat;
      publishChatProject(nextProject, chatId);
    } else if (cachedChat?.id === chatId) {
      cachedChat = { ...cachedChat, title: chatTitle(nextMessages.find(item => item.role === 'user')?.text), updatedAt: date, messages: nextMessages };
      api.persistChat(previous.projectId, persistedChat(cachedChat)).catch(error => notify(errorText(error)));
    }
    tabCache.current.set(id, { ...previous, chatId, chat: cachedChat, messages: nextMessages });
    return nextMessages;
  }
  function rememberTab(persist = true) {
    if (!workspaceRef.current.activeId || !projectRef.current) return;
    const current = editorRef.current;
    const cached = tabCache.current.get(workspaceRef.current.activeId) || {};
    const view = { chapterId: activeId, selection: current && !current.isDestroyed ? { from: current.state.selection.from, to: current.state.selection.to } : undefined, scrollTop: current?.view.dom.closest('.writing-scroll')?.scrollTop || 0 };
    paneSnapshots.current.set(workspaceRef.current.activeId, { project: projectRef.current, chapterId: activeId, epoch, tracking, history: historyRef.current, path, binding: bindingRef.current, saveState, saveError, historyError: historyLoadError.current });
    const selected = getActiveChat(projectRef.current);
    // Consecutive file opens can share a callback from an earlier render. Read
    // the conversation from the current project instead of stale UI messages.
    tabCache.current.set(workspaceRef.current.activeId, { ...cached, projectId: projectRef.current.id, view, chatId: selected?.id || null, chat: selected, messages: selected?.messages || [], instruction, query, replacement, searchOpen, searchScope, searchOptions, activeSearchId, activeCommentId, sessionStart: sessionStart.current, agentActivity });
    // Keep a small LRU of fully parsed manuscripts and journals. Switching back
    // to a recent novel should not normalize every chapter or replay its entire
    // edit ledger again. Keep visible projects plus four recently hidden tabs.
    const id = workspaceRef.current.activeId, warm = warmTabs.current;
    warm.delete(id); warm.set(id, { project: projectRef.current, history: historyRef.current });
    return persist ? api.rememberProjectView(view, capturePaneViews(id), id) : undefined;
  }
  function trimWarmTabs(panes) {
    const visible = new Set(panes.map(pane => pane.id));
    const hidden = [...warmTabs.current.keys()].filter(id => !visible.has(id));
    for (const id of hidden.slice(0, -4)) {
      warmTabs.current.delete(id);
      locallySavedProjects.current.delete(id);
    }
  }
  async function installWorkspace(result, placement = null, warm = warmTabs.current.get(result.workspace.activeId)) {
    const nextWorkspace = result.workspace;
    let cached = tabCache.current.get(nextWorkspace.activeId);
    let next, history;
    const warmMatch = warm?.project?.id && (result.cachedProject || warm.project.id === result.project?.id && warm.project.historySequence === result.project?.historySequence);
    if (warmMatch) {
      // The main process remains authoritative for metadata/chat changes, while
      // the immutable chapter objects retain renderer-side caches.
      next = normalizeProjectChats(result.cachedProject ? warm.project : { ...result.project, chapters: warm.project.chapters });
      history = { project: next, journal: warm.history, recoveredEvents: 0 };
      publishHistory(warm.history);
      warmTabs.current.delete(nextWorkspace.activeId); warmTabs.current.set(nextWorkspace.activeId, { project: next, history: warm.history });
    } else {
      next = normalizeProjectChats(normalizeHistoryProject(result.project || { ...newProject(), language: prefsRef.current.language }, schema));
      try { history = await loadHistory(next); }
      catch (error) {
        const previous = workspaceRef.current.activeId;
        // The main process selected the destination before we read its journal.
        // Restore the previous selection before accepting edits or saves there.
        if (projectRef.current && previous !== nextWorkspace.activeId && nextWorkspace.tabs.some(tab => tab.id === previous)) {
          const old = projectRef.current;
          const restored = await api.activateProject(previous, { projectId: old.id, historySequence: old.historySequence }).catch(() => null);
          if (restored) {
            workspaceRef.current = restored.workspace; setWorkspace(restored.workspace);
            throw new Error(`Could not open “${next.title}”. ${errorText(error)} Try the tab again.`);
          }
        }
        // At startup (or after closing the old tab) there is no safe editor to
        // return to. Retry from the durable session without publishing a new init.
        clearTimeout(autosaveTimer.current); projectRef.current = null; historyRef.current = null;
        setProject(null); setBooted(false); setBootError(errorText(error));
        throw error;
      }
      next = history.project;
    }
    setTracking(false); setActiveRevision(null); setTrackingIssue('');
    cached = tabCache.current.get(nextWorkspace.activeId) || cached;
    next = normalizeProjectChats(next);
    if (cached?.messages?.length && !cached.chatId) next = adoptChatMessages(next, cached.messages);
    let cachedChatId = cached?.chatId && (next.chats || []).some(chat => chat.id === cached.chatId) ? cached.chatId : next.activeChatId;
    if (cached?.chatId && !(next.chats || []).some(chat => chat.id === cached.chatId) && cached.chat) {
      next = { ...next, chats: [...(next.chats || []), { ...cached.chat, messages: cached.messages || cached.chat.messages || [] }], activeChatId: cached.chatId };
      cachedChatId = cached.chatId;
    }
    let cachedMessages = Array.isArray(cached?.messages) && cachedChatId === cached?.chatId ? cached.messages : (next.chats || []).find(chat => chat.id === cachedChatId)?.messages || [];
    const selectedChat = getActiveChat(next);
    if (cachedChatId && (selectedChat?.id !== cachedChatId || selectedChat.messages !== cachedMessages)) next = withChatMessages(next, cachedChatId, cachedMessages);
    let cachedActivity = cached?.agentActivity || [], pendingError = '';
    if (cached?.pendingAgent) {
      const pendingAgent = cached.pendingAgent;
      try {
        let applied;
        try { applied = await applyAgentResult(next, pendingAgent.result, schema); }
        catch (error) {
          if (!pendingAgent.baseline) throw error;
          const baselineApplied = await applyAgentResult(pendingAgent.baseline, pendingAgent.result, schema);
          applied = rebaseAgentResult(pendingAgent.baseline, next, baselineApplied, pendingAgent.result);
        }
        let historyEntryId = null;
        if (applied.changeCount) {
          const recorded = recordProjectChange(history.journal, next, applied.project, { label: `AI: ${pendingAgent.instruction.slice(0, 140)}`, chapterId: pendingAgent.chapterId });
          next = { ...applied.project, historySequence: recorded.sequence, updatedAt: new Date().toISOString() };
          historyEntryId = recorded.entries.at(-1)?.id || null;
          publishHistory(recorded);
          history = { ...history, project: next, journal: recorded };
        }
        cachedMessages = cachedMessages.map(message => message.id === pendingAgent.messageId ? { ...message, pending: false, edits: applied.changeCount, historyEntryId } : message);
      } catch (error) {
        pendingError = errorText(error);
        cachedMessages = cachedMessages.map(message => message.id === pendingAgent.messageId ? { ...message, pending: false, warning: pendingError } : message);
      }
      if (cachedChatId) next = withChatMessages(next, cachedChatId, cachedMessages);
      cached = { ...cached, pendingAgent: null, unread: false, chatId: cachedChatId, chat: (next.chats || []).find(chat => chat.id === cachedChatId), messages: cachedMessages };
      tabCache.current.set(nextWorkspace.activeId, cached);
    } else if (cached?.unread) {
      cached = { ...cached, unread: false };
      tabCache.current.set(nextWorkspace.activeId, cached);
    }
    const view = cached?.view || nextWorkspace.tabs.find(tab => tab.id === nextWorkspace.activeId)?.view || {};
    const chapterId = next.chapters.some(chapter => chapter.id === view.chapterId) ? view.chapterId : next.chapters[0].id;
    const resident = paneSnapshots.current.get(nextWorkspace.activeId), residentEditor = paneEditors.current.get(nextWorkspace.activeId);
    const keepEditor = resident && residentEditor && !residentEditor.isDestroyed && resident.chapterId === chapterId && resident.project.chapters.find(item => item.id === chapterId)?.content === next.chapters.find(item => item.id === chapterId)?.content;
    restoreSelection.current = !keepEditor && view.selection ? { type: 'text', anchor: view.selection.from, head: view.selection.to } : null;
    restoreScroll.current = keepEditor || !Number.isFinite(view.scrollTop) ? null : view.scrollTop;
    const previousId = workspaceRef.current.activeId;
    if (previousId !== nextWorkspace.activeId || projectRef.current?.id !== next.id) {
      // Never expose the previous document's checkpoint actions while the new
      // history loads, or let a late response overwrite the focused context.
      gitHistoryRequest.current++;
      setGitHistory({ available: true, entries: [], loading: true });
      setCommentFocus(0);
    }
    let nextPanes = placement ? placePane(panesRef.current, nextWorkspace.activeId, placement.target, placement.side) : panesRef.current;
    nextPanes = reconcilePanes(nextPanes, nextWorkspace.tabs.map(tab => tab.id), nextWorkspace.activeId, previousId);
    panesRef.current = nextPanes; setPanes(nextPanes); trimWarmTabs(nextPanes);
    for (const id of paneSnapshots.current.keys()) if (!nextPanes.some(pane => pane.id === id)) paneSnapshots.current.delete(id);
    if (previousId !== nextWorkspace.activeId || !keepEditor) { editorRef.current = null; setEditor(null); }
    workspaceRef.current = nextWorkspace; setWorkspace(nextWorkspace);
    projectRef.current = next; setProject(next); setPath(result.path); bindingRef.current = result.binding; setBinding(result.binding); setActiveId(chapterId); setEpoch(x => keepEditor ? resident.epoch : x + 1);
    if (keepEditor) setTracking(resident.tracking);
    setMessages(cachedMessages); setInstruction(cached?.instruction || ''); setQuery(cached?.query || ''); setReplacement(cached?.replacement || ''); setSearchOpen(cached?.searchOpen || false); setSearchScope(cached?.searchScope || 'manuscript'); setSearchOptions(cached?.searchOptions || { caseSensitive: false, wholeWord: false }); setActiveSearchId(cached?.activeSearchId || null); setActiveCommentId(cached?.activeCommentId || null); setAgentActivity(cachedActivity);
    setBusy(requestRef.current?.mode === 'chat' ? requestRef.current.tabId === nextWorkspace.activeId ? 'chat' : 'background-chat' : null);
    setSaveError(''); setSaveState('saved'); setAiError(pendingError); setRenameId(null); rejected.current = []; lastRequest.current = null; sessionStart.current = cached?.sessionStart ?? projectWords(next);
    if (pendingError) notify(pendingError);
  }
  function projectTransition(action, recoveryOnly = false, preserveChat = false, targetId = null) {
    if (transition.current || tabReordering.current) return;
    if (namedSave.current) return namedSaveCompletion.current.then(() => projectTransition(action, recoveryOnly, preserveChat, targetId));
    const started = performance.now();
    setSwitching(true); setOpeningTab(targetId);
    // Block editor input immediately while saves and view state move to the
    // destination tab. Chat requests may continue against their captured project.
    document.querySelector('.workspace')?.setAttribute('inert', '');
    const work = (async () => {
      try {
        clearTimeout(autosaveTimer.current);
        if (!preserveChat || requestRef.current?.mode !== 'chat') {
          const cancelled = dismiss();
          // An existing tab can open as soon as its outgoing document is safe.
          // The provider retains its slot until its cancellation settles.
          if (!targetId) await cancelled;
        }
        await pendingSave.current;
        if (!recoveryOnly && locallySavedProjects.current.get(workspaceRef.current.activeId) !== projectRef.current) await saveLocal();
        await rememberTab();
        opening.current = true;
        const openingStarted = performance.now();
        await action();
        if (targetId) reportTabSwitch(started, openingStarted, () => workspaceRef.current.activeId === targetId && !transition.current);
      }
      catch (error) { notify(errorText(error)); }
      finally { opening.current = false; transition.current = null; setSwitching(false); setOpeningTab(null); document.querySelector('.workspace')?.removeAttribute('inert'); }
    })();
    transition.current = work; return work;
  }
  function switchProject(id) {
    if (id === workspaceRef.current.activeId) return;
    if (focusVisiblePane(id)) return;
    return projectTransition(() => activateStoredTab(id), false, true, id);
  }
  async function activateStoredTab(id, placement) {
    // Negotiate the cache hit after saving the outgoing view. Hold the exact
    // snapshot across IPC when the main process omits the manuscript payload.
    const warm = warmTabs.current.get(id);
    const identity = warm?.project ? { projectId: warm.project.id, historySequence: warm.project.historySequence } : undefined;
    await installWorkspace(await api.activateProject(id, identity), placement, warm);
  }
  function resizePanes(index, sizes) {
    setPanes(previous => {
      const next = normalizePanes(previous.map((pane, i) => i === index || i === index + 1 ? { ...pane, size: sizes[i - index] } : pane));
      panesRef.current = next; return next;
    });
  }
  async function multitaskProject(id, target = workspaceRef.current.activeId, side = 'right') {
    if (id === target || transition.current || namedSave.current || tabReordering.current || !workspaceRef.current.tabs.some(tab => tab.id === id)) return;
    if (panesRef.current.some(pane => pane.id === id)) {
      const next = placePane(panesRef.current, id, target, side); panesRef.current = next; setPanes(next); return;
    }
    await projectTransition(() => activateStoredTab(id, { target, side }), false, true, id);
  }
  function focusVisiblePane(id) {
    if (id === workspaceRef.current.activeId) return true;
    const resident = paneSnapshots.current.get(id), current = paneEditors.current.get(id), cached = tabCache.current.get(id) || {};
    if (!api.focusProject || transition.current || namedSave.current || tabReordering.current || modal || !resident?.history || !current || current.isDestroyed || cached.pendingAgent) return false;
    const leaving = workspaceRef.current.activeId;
    // Queue persistence using captured document/binding identities. Nothing in
    // the native mouse gesture waits for disk, IPC, encoding or history replay.
    rememberTab().catch(error => notify(errorText(error)));
    if (locallySavedProjects.current.get(leaving) !== projectRef.current) saveLocal().catch(() => {});
    else clearTimeout(autosaveTimer.current);
    if (requestRef.current?.mode !== 'chat') dismiss();
    let next = resident.project;
    if (cached.chatId && cached.messages && (next.activeChatId !== cached.chatId || getActiveChat(next)?.messages !== cached.messages)) next = withChatMessages(next, cached.chatId, cached.messages);
    const nextWorkspace = { ...workspaceRef.current, activeId: id };
    flushSync(() => {
      workspaceRef.current = nextWorkspace; setWorkspace(nextWorkspace);
      projectRef.current = next; setProject(next);
      historyRef.current = resident.history; setJournal(resident.history); historyLoadError.current = resident.historyError || '';
      bindingRef.current = resident.binding; setBinding(resident.binding); setPath(resident.path);
      restoreSelection.current = null; restoreScroll.current = null;
      setActiveId(resident.chapterId); setEpoch(resident.epoch); setTracking(resident.tracking);
      current.storage.wraiterContext = { projectId: next.id, chapterId: resident.chapterId };
      editorRef.current = current; setEditor(current);
      setSaveState(resident.saveState || 'saved'); setSaveError(resident.saveError || '');
      setMessages(cached.messages || getActiveChat(next)?.messages || []); setInstruction(cached.instruction || '');
      setQuery(cached.query || ''); setReplacement(cached.replacement || ''); setSearchOpen(cached.searchOpen || false); setSearchScope(cached.searchScope || 'manuscript'); setSearchOptions(cached.searchOptions || { caseSensitive: false, wholeWord: false }); setActiveSearchId(cached.activeSearchId || null);
      setActiveCommentId(cached.activeCommentId || null); setCommentFocus(0); setAgentActivity(cached.agentActivity || []);
      setActiveRevision(null); setTrackingIssue(''); setRenameId(null); setAiError(''); setProposal(null); setGhost(null);
      setBusy(requestRef.current?.mode === 'chat' ? requestRef.current.tabId === id ? 'chat' : 'background-chat' : null);
      gitHistoryRequest.current++; setGitHistory({ available: true, entries: [], loading: true });
      sessionStart.current = cached.sessionStart ?? projectWords(next); rejected.current = []; lastRequest.current = null;
    });
    api.focusProject(id).catch(error => notify(errorText(error)));
    return workspaceRef.current.activeId !== leaving;
  }
  function activatePane(id, pointer) {
    if (focusVisiblePane(id)) return true;
    if (transition.current || namedSave.current || modal) return false;
    // A repaired journal or pending assistant edit can still require a full
    // replacement. Ordinary visible-pane focus always takes the resident path.
    Promise.resolve(switchProject(id)).then(() => {
      if (workspaceRef.current.activeId !== id) return;
      const current = paneEditors.current.get(id);
      if (current && !current.isDestroyed && pointer?.target?.closest('.manuscript')) current.view.focus();
    });
    return false;
  }
  async function removePane(id) {
    if (panesRef.current.length < 2 || transition.current || namedSave.current) return;
    if (id === workspaceRef.current.activeId) {
      const index = panesRef.current.findIndex(pane => pane.id === id);
      await switchProject((panesRef.current[index + 1] || panesRef.current[index - 1]).id);
      if (workspaceRef.current.activeId === id) return;
    }
    const next = normalizePanes(panesRef.current.filter(pane => pane.id !== id)); panesRef.current = next; setPanes(next); paneSnapshots.current.delete(id); trimWarmTabs(next);
  }
  function closeProject(id = workspaceRef.current.activeId) {
    if (tabReordering.current) return;
    return projectTransition(async () => { const result = await api.closeProject(id); tabCache.current.delete(id); warmTabs.current.delete(id); locallySavedProjects.current.delete(id); await installWorkspace(result); if (result.archivedPath) notify('Draft preserved in File → Open recent.'); });
  }
  async function moveProjectTab(id, target, after) {
    if (transition.current || namedSave.current || tabReordering.current) return;
    const current = workspaceRef.current, tabs = moveItem(current.tabs, id, target, after);
    if (tabs === current.tabs) return;
    tabReordering.current = true; setReorderingTabs(true);
    try { const next = await api.reorderProjects(tabs.map(tab => tab.id)); workspaceRef.current = next; setWorkspace(next); }
    catch (error) { notify(errorText(error)); }
    finally { tabReordering.current = false; setReorderingTabs(false); }
  }
  async function tabMenuAction(command, id) {
    const current = workspaceRef.current, index = current.tabs.findIndex(tab => tab.id === id);
    if (index < 0 || transition.current || tabReordering.current || namedSave.current || document.querySelector('[role="dialog"]')) return;
    if (command === 'tab-multitask-left' || command === 'tab-multitask-right') { await multitaskProject(id, current.activeId, command.endsWith('left') ? 'left' : 'right'); return; }
    if (command === 'tab-multitask-remove') { await removePane(id); return; }
    const documentCommand = { 'tab-save': 'save', 'tab-save-as': 'save-copy', 'tab-export': 'export', 'tab-print': 'print', 'tab-history': 'history' }[command];
    if (documentCommand) {
      await switchProject(id);
      if (workspaceRef.current.activeId === id) setPendingTabCommand({ id, command: documentCommand });
      return;
    }
    if (['tab-reveal', 'tab-copy-path', 'tab-copy-name'].includes(command)) {
      api.tabFileAction(id, command.slice(4)).then(() => {
        const message = { 'tab-copy-path': 'File path copied.', 'tab-copy-name': 'File name copied.' }[command];
        if (message) notify(message);
      }).catch(error => notify(errorText(error)));
      return;
    }
    if (command === 'tab-close') { closeProject(id); return; }
    if (['tab-left', 'tab-right'].includes(command)) { const right = command === 'tab-right', target = current.tabs[index + (right ? 1 : -1)]; if (target) moveProjectTab(id, target.id, right); return; }
    const ids = command === 'tab-close-others' ? current.tabs.filter(tab => tab.id !== id).map(tab => tab.id) : command === 'tab-close-right' ? current.tabs.slice(index + 1).map(tab => tab.id) : [];
    if (!ids.length) return;
    return projectTransition(async () => {
      let result, preserved = false;
      for (const closing of ids) { result = await api.closeProject(closing); preserved ||= !!result.archivedPath; tabCache.current.delete(closing); warmTabs.current.delete(closing); locallySavedProjects.current.delete(closing); }
      await installWorkspace(result); if (preserved) notify('Drafts preserved in File → Open recent.');
    });
  }
  function cycleProject(direction, focusTab = false) {
    const current = workspaceRef.current, index = current.tabs.findIndex(tab => tab.id === current.activeId);
    if (current.tabs.length > 1) {
      const id = current.tabs[(index + direction + current.tabs.length) % current.tabs.length].id;
      Promise.resolve(switchProject(id)).then(() => { if (focusTab) document.getElementById(`project-tab-${id}`)?.focus(); });
    }
  }
  async function openDocument(recent, external = false) {
    let outcome = null;
    await projectTransition(async () => {
      try {
      const result = external === 'drop' ? await api.openDroppedDocument(recent) : external ? await api.openExternalFile(recent) : recent ? await api.openRecent(recent) : await api.open();
      if (!result) return;
      if (result.import) {
        const { importDocument } = await import('./io.js');
        const imported = await importDocument(result, extensions), normalized = normalizeHistoryProject(imported.project, schema);
        const attached = await api.bindNative(normalized, { openToken: result.openToken, fidelity: imported.fidelity || { requiresReview: !!imported.warning, warnings: imported.warning ? [imported.warning] : [] } });
        await installWorkspace(attached);
        if (imported.warning) { externalBlocked.current = true; setModal({ type: 'notice', title: 'Document compatibility', text: imported.warning + '\n\nThe file remains attached in its original format. The first save will let you review these differences.' }); }
      } else await installWorkspace(result);
      outcome = `${external === 'drop' ? recent.name : 'Document'} opened.`;
      } catch (error) { outcome = `${external === 'drop' ? recent.name : 'Document'}: ${errorText(error)}`; throw error; }
    }, false, true);
    return outcome;
  }
  async function openDroppedDocuments() {
    if (!droppedQueue.current.length || droppedOpening.current || externalBlocked.current || transition.current || namedSave.current || tabReordering.current) return;
    droppedOpening.current = true;
    try {
      while (droppedQueue.current.length && !externalBlocked.current && !transition.current && !namedSave.current) {
        const file = droppedQueue.current.shift(), outcome = await openDocument(file, 'drop');
        dropOutcomes.current.push(outcome || `${file.name}: could not open this file.`);
      }
      if (!droppedQueue.current.length) { notify(dropOutcomes.current.join(' ')); dropOutcomes.current = []; }
    } finally { droppedOpening.current = false; }
  }
  useEffect(() => { if (booted && !modal && !switching && !savingNamed && !reorderingTabs) void openDroppedDocuments(); }, [booted, modal, switching, savingNamed, reorderingTabs]);
  function attachReferences(items) {
    const current = projectRef.current, next = [...(current.references || []), ...items.map(item => ({ ...item, id: uid(), enabled: true }))];
    if (next.length > 20) { notify('Keep up to 20 references per manuscript.'); return false; }
    updateProject({ references: next }, 'Attach references'); return true;
  }
  async function captureFileDrop(event) {
    if (!hasFileTransfer(event.dataTransfer)) return;
    const files = transferFiles(event.dataTransfer), reference = !!event.target.closest?.('.reference-panel');
    const documents = files.filter(file => DOCUMENT_EXTENSIONS.includes(extensionOf(file.name)));
    if (!reference && !documents.length) return;
    event.preventDefault(); event.stopPropagation(); document.querySelector('.reference-panel')?.removeAttribute('data-file-drop'); editorRef.current?.view.dom.removeAttribute('data-image-drop');
    if (!canImportImages(editorRef.current) || droppedOpening.current || droppedQueue.current.length) { notify('The document is busy. Drop the files again when the current operation finishes.'); return; }
    if (reference) {
      const projectId = projectRef.current.id, selected = files.filter(file => ['txt', 'md'].includes(extensionOf(file.name))), messages = files.filter(file => !selected.includes(file)).map(file => `${file.name}: references must be Markdown or text.`);
      const available = 20 - (projectRef.current.references || []).length;
      selected.slice(Math.max(0, available)).forEach(file => messages.push(`${file.name}: the reference limit is 20 files.`));
      const outcomes = await Promise.allSettled(selected.slice(0, Math.max(0, available)).map(file => api.addDroppedReference(file)));
      const items = [];
      outcomes.forEach((result, index) => { if (result.status === 'fulfilled') { items.push(...result.value); messages.push(`${selected[index].name} attached.`); } else messages.push(`${selected[index].name}: ${errorText(result.reason)}`); });
      if (projectRef.current.id !== projectId || transition.current || namedSave.current) { notify('The project changed. Drop the reference files into the intended project again.'); return; }
      if (items.length) attachReferences(items); notify(messages.join(' ')); return;
    }
    const pictures = files.filter(file => IMAGE_EXTENSIONS.includes(extensionOf(file.name))), messages = files.filter(file => !documents.includes(file) && !pictures.includes(file)).map(file => `${file.name}: unsupported file type.`);
    if (pictures.length) {
      if (event.target.closest?.('.writing-scroll')) { const imported = await insertDroppedImages(editorRef.current, pictures, { left: event.clientX, top: event.clientY }); messages.push(imported ? `${pictures.map(file => file.name).join(', ')} inserted into the manuscript.` : 'Images could not be inserted; drop them onto the page again.'); }
      else pictures.forEach(file => messages.push(`${file.name}: drop this image onto a manuscript page.`));
    }
    droppedQueue.current.push(...documents); dropOutcomes.current.push(...messages); await openDroppedDocuments();
  }
  function captureFileHover(event) {
    if (!hasFileTransfer(event.dataTransfer)) return;
    const reference = event.target.closest?.('.reference-panel');
    if (reference) { event.preventDefault(); event.stopPropagation(); reference.dataset.fileDrop = 'ready'; event.dataTransfer.dropEffect = 'copy'; }
  }
  async function openExternalFiles() {
    if (externalOpening.current || externalBlocked.current || transition.current || namedSave.current) return;
    externalOpening.current = true;
    try {
      while (!externalBlocked.current && !transition.current && !namedSave.current) {
        const target = await api.nextExternalFile();
        if (!target || externalBlocked.current || transition.current || namedSave.current) break;
        try { await openDocument(target, true); }
        finally { await api.completeExternalFile(target); }
      }
    } catch (error) { notify(errorText(error)); }
    finally { externalOpening.current = false; }
  }
  function reloadDocument(locate = false) {
    if (!path || !api.reloadProject) return;
    return projectTransition(async () => {
      const previousId = workspaceRef.current.activeId, captured = projectRef.current;
      let result = await api.reloadProject(captured, historyRef.current?.events.slice(persistedHistory.current.get(captured.id) || 0) || [], { locate });
      if (!result) return;
      let warning;
      if (result.import) {
        const { importDocument } = await import('./io.js');
        const imported = await importDocument(result, extensions); warning = imported.warning;
        const reloaded = { ...imported.project, notes: captured.notes || '', style: captured.style || '', references: captured.references || [], chats: captured.chats || [], activeChatId: captured.activeChatId || null };
        result = await api.bindNative(normalizeHistoryProject(reloaded, schema), { openToken: result.openToken, fidelity: imported.fidelity || { requiresReview: !!warning, warnings: warning ? [warning] : [] } });
      }
      tabCache.current.delete(previousId);
      warmTabs.current.delete(previousId);
      locallySavedProjects.current.delete(previousId);
      await installWorkspace(result);
      setSourceStatus(null);
      notify('File refreshed. Your previous draft is available in File → Open recent.');
      if (warning) setModal({ type: 'notice', title: 'Document compatibility', text: warning });
    }, true);
  }
  async function createNew() {
    return projectTransition(async () => { await installWorkspace(await api.newProject({ ...newProject(), language: prefsRef.current.language })); setModal(null); }, false, true);
  }
  async function createFromTemplate(templateProject) {
    return projectTransition(async () => { await installWorkspace(await api.newProject(templateProject)); setModal(null); }, false, true);
  }
  async function createTutorialDocument() {
    let result;
    await projectTransition(async () => { result = await api.newProject(tutorialProject()); await installWorkspace(result); setModal(null); });
    return result;
  }
  async function activateTutorialDocument(id) {
    if (id === workspaceRef.current.activeId) return { project: projectRef.current };
    let result;
    await projectTransition(async () => { result = await api.activateProject(id); await installWorkspace(result); });
    return result;
  }
  function changeChapter(id) { if (requestRef.current?.mode !== 'chat') dismiss(); setActiveId(id); setActiveSearchId(null); setRenameId(null); }
  function addChapter() {
    dismiss(); const next = { id: uid(), title: `Chapter ${project.chapters.length + 1}`, status: 'Draft', content: blankContent() };
    updateProject({ chapters: [...project.chapters, next] }); setActiveId(next.id); setRenameId(next.id);
    tourRef.current?.emit('chapter-created', { chapterId: next.id });
  }
  function editChapter(id, update) { updateProject({ chapters: projectRef.current.chapters.map(c => c.id === id ? { ...c, ...update } : c) }); }
  function chapterActionsBlocked() {
    return !projectRef.current || !!(requestRef.current || transition.current || namedSave.current);
  }
  function chapterTarget(chapterId) {
    return { chapterId, projectId: projectRef.current.id, tabId: workspaceRef.current.activeId };
  }
  function isCurrentChapterTarget(target) {
    const current = projectRef.current;
    return current?.id === target.projectId && workspaceRef.current.activeId === target.tabId &&
      current.chapters.some(item => item.id === target.chapterId);
  }
  function renameOutlineChapter(id, title) {
    if (chapterActionsBlocked()) return;
    const current = projectRef.current, item = current.chapters.find(chapter => chapter.id === id);
    if (!item || item.title === title) return;
    try {
      const chapters = current.chapters.map(chapter => chapter === item ? { ...chapter, title } : chapter);
      commitProjectBatch({ ...current, chapters }, 'Rename chapter');
    } catch (error) { notify(errorText(error)); }
  }
  function openChapterDelete(id) {
    const current = projectRef.current, item = current?.chapters.find(chapter => chapter.id === id);
    if (!item || current.chapters.length < 2 || chapterActionsBlocked() || externalBlocked.current) return;
    setModal({ type: 'delete-chapter', ...chapterTarget(id), title: item.title });
  }
  function confirmChapterDelete() {
    setModal(null);
    if (chapterActionsBlocked() || !isCurrentChapterTarget(modal)) return;
    const current = projectRef.current, index = current.chapters.findIndex(item => item.id === modal.chapterId);
    if (current.chapters.length < 2) return;
    const chapters = current.chapters.filter(item => item.id !== modal.chapterId);
    const replacement = activeId === modal.chapterId ? chapters[Math.min(index, chapters.length - 1)] : null;
    try {
      const snapshots = [snapshot(current, 'Before deleting a chapter'), ...(current.snapshots || [])].slice(0, 20);
      const selection = replacement && Selection.atStart(schema.nodeFromJSON(replacement.content)).toJSON();
      commitProjectBatch({ ...current, chapters, snapshots }, 'Delete chapter', replacement?.id ?? activeId, selection);
      if (replacement) setActiveSearchId(null);
      setRenameId(null);
    } catch (error) { notify(errorText(error)); }
  }
  function divideChapter() {
    const current = editorRef.current;
    if (!current || current.isDestroyed || !current.isEditable || requestRef.current || transition.current || namedSave.current) return;
    if (current.storage.wraiterContext?.projectId !== projectRef.current.id || current.storage.wraiterContext?.chapterId !== activeId) return;
    try {
      const result = splitChapterAtCursor(projectRef.current, activeId, current.state);
      commitProjectBatch(result.project, 'Divide chapter', result.chapterId, result.selection);
      setActiveSearchId(null); setRenameId(null);
      notify(`Moved the rest of the chapter to “${result.title}”. Use Undo to revert this change.`);
    } catch (error) { notify(errorText(error)); }
  }
  function reorderChapter(id, direction) {
    const chapters = [...project.chapters], index = chapters.findIndex(c => c.id === id), target = index + direction;
    if (target < 0 || target >= chapters.length) return;
    [chapters[index], chapters[target]] = [chapters[target], chapters[index]]; updateProject({ chapters }, 'Reorder chapters');
  }
  function moveChapter(id, target, after) { if (requestRef.current || transition.current || namedSave.current) return; const current = projectRef.current, chapters = moveItem(current.chapters, id, target, after); if (chapters !== current.chapters) updateProject({ chapters }, 'Reorder chapters'); }
  async function loadGitHistory() {
    const projectId = projectRef.current?.id, tabId = workspaceRef.current.activeId, request = ++gitHistoryRequest.current;
    const isCurrent = () => request === gitHistoryRequest.current && projectRef.current?.id === projectId && workspaceRef.current.activeId === tabId;
    setGitHistory(previous => previous.entries.length || previous.loading ? previous : { ...previous, loading: true });
    try { await saveLocal(); if (!isCurrent()) return; const result = await api.listGitHistory(projectId); if (isCurrent()) setGitHistory(result); }
    catch (error) { if (isCurrent()) setGitHistory({ available: false, entries: [], error: errorText(error) }); }
  }
  async function createSnapshot(label, preserveRevision) {
    if (typeof label !== 'string') { setModal({ type: 'snapshot' }); return; }
    try {
      await pendingSave.current;
      await api.commitGitSnapshot(projectRef.current, label || 'Version checkpoint', preserveRevision);
      await loadGitHistory(); setModal(null); notify('Version saved.'); return true;
    } catch (error) { notify(errorText(error)); return false; }
  }
  async function previewGitVersion(item, fromMap = false) {
    try {
      const version = await api.getGitRevision(item.revision);
      if (version.id !== projectRef.current?.id) return;
      const chapter = version.chapters.find(chapter => chapter.title === item.passage?.excerpts?.[0]?.chapter) || version.chapters.find(chapter => chapter.id === item.chapterId || chapter.title === item.location) || version.chapters[0];
      setModal({ type: 'git-preview', item, version, chapterId: chapter.id, fromMap });
    } catch (error) { notify(errorText(error)); }
  }
  async function prepareBranchMerge(target, tabId, revision) {
    await saveLocal();
    if (projectRef.current !== target || workspaceRef.current.activeId !== tabId || historyLoadError.current) throw new Error('The manuscript changed. Reopen the merge.');
    const context = await api.prepareGitMerge(tabId, target.id, revision);
    return { ...context, base: normalizeHistoryProject(context.base, schema), source: normalizeHistoryProject(context.source, schema) };
  }
  async function applyBranchMerge(review, context, candidate) {
    const { target, tabId, item } = review;
    if (target !== projectRef.current || tabId !== workspaceRef.current.activeId || chapterActionsBlocked() || historyLoadError.current) throw new Error('The current draft changed. Review the merge again.');
    namedSave.current = true; setSavingNamed(true);
    let finished; namedSaveCompletion.current = new Promise(resolve => { finished = resolve; });
    try {
      const normalized = reconcileCommentChapters(normalizeHistoryProject(candidate, schema), schema);
      for (const chapter of normalized.chapters) schema.nodeFromJSON(chapter.content).check();
      const chapterId = normalized.chapters.some(chapter => chapter.id === activeId) ? activeId : normalized.chapters[0].id;
      const title = item.displayTitle || item.title || item.message, previous = historyRef.current;
      const history = recordProjectChange(previous, target, normalized, { label: 'Merge · ' + title, chapterId: activeId, chapterIdAfter: chapterId });
      const next = { ...normalized, historySequence: history.sequence, updatedAt: new Date().toISOString() };
      const { base, source, ...expected } = context;
      const merged = await api.applyGitMerge(tabId, expected, next, history === previous ? null : history.events.at(-1), title);
      historyMapView.current = null;
      persistedHistory.current.set(next.id, history.sequence);
      projectRef.current = next; publishHistory(history); setProject(next); setActiveId(chapterId); setEpoch(value => value + 1);
      try {
        if (merged?.pending) { setSaveState('error'); setSaveError(merged.warning); }
        else await saveLocal();
        await loadGitHistory();
        notify(merged?.pending ? 'Merged into this browser’s draft. ' + merged.warning : 'Merged into the current draft.');
      }
      catch (error) { notify('Merge recorded in history. ' + errorText(error)); }
      setModal(null);
    } finally { namedSave.current = false; setSavingNamed(false); finished(); }
  }
  async function restoreGitVersion(revision) {
    try {
      if (!await createSnapshot('Before restoring a version', revision)) return;
      const previous = await api.getGitRevision(revision);
      await api.activateGitRevision(revision);
      historyMapView.current = null;
      const restored = { ...previous, id: projectRef.current.id, comments: structuredClone(previous.comments || []), chats: projectRef.current.chats || [], activeChatId: projectRef.current.activeChatId || null, updatedAt: new Date().toISOString(), historySequence: historyRef.current.sequence };
      const selectedChapter = previous.chapters.find(chapter => chapter.id === (modal?.chapterId || modal?.item?.chapterId) || chapter.title === modal?.item?.location) || previous.chapters[0];
      dismiss(); updateProject(restored, `Restore checkpoint ${revision.slice(0, 8)}`); setActiveId(selectedChapter.id); setEpoch(value => value + 1); setModal(null);
      await saveLocal();
      await loadGitHistory();
      notify('Version restored. New edits will continue on a path from this checkpoint.');
    } catch (error) { notify(errorText(error)); }
  }
  function applyProofreadSuggestions(ids, findings) {
    const baseline = projectRef.current;
    const result = applyProofreadingFixes(baseline, findings, ids, schema);
    result.project = reconcileCommentChapters(result.project, schema);
    if (!result.changeCount) return result.findings;
    const history = recordProjectChange(historyRef.current, baseline, result.project, { label: `Proofread: apply ${result.changeCount} correction${result.changeCount === 1 ? '' : 's'}`, chapterId: activeId });
    const next = { ...result.project, historySequence: history.sequence, updatedAt: new Date().toISOString() };
    projectRef.current = next; publishHistory(history); setProject(next); setEpoch(value => value + 1);
    notify(`Applied ${result.changeCount} proofreading correction${result.changeCount === 1 ? '' : 's'}. Use Undo to revert this change.`);
    return result.findings;
  }
  async function exportDocument(format, options = {}) {
    try {
      const selected = modal?.selectionDoc;
      if (options.scope === 'selection' && !selected) throw new Error('Select the text to export first.');
      const captured = projectRef.current;
      const { exportPayload } = await import('./io.js');
      const payload = await exportPayload(captured, format, extensions, { ...options, selectionDoc: selected });
      if (options.destination === 'clipboard') {
        await api.exportClipboard(payload);
        setModal(null); notify('Exported to clipboard.');
        return;
      }
      if (options.destination === 'preview') {
        await api.previewPDF(payload);
        setModal(null); notify('PDF preview opened. Use its print control to print.');
        return;
      }
      const result = await api.exportFile(payload);
      if (result) { setModal(null); notify(`Exported to ${result}`); if (payload.warning) setModal({ type: 'notice', title: 'Export details', text: payload.warning }); }
    }
    catch (error) { notify(errorText(error)); }
  }
  function openExport(mode = 'export') {
    const current = editorRef.current;
    let selectionDoc = null;
    if (current && !current.state.selection.empty) {
      const { from, to } = current.state.selection;
      selectionDoc = current.state.doc.cut(from, to).toJSON();
    }
    setModal({ type: 'export', selectionDoc, print: mode === 'print' });
  }
  function handleEditorReady(current) {
    if (current) current.storage.wraiterContext = { projectId: projectRef.current?.id, chapterId: activeId };
    editorRef.current = current; setEditor(current);
    if (current) setTimeout(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (dialog && !dialog.contains(document.activeElement)) dialog.querySelector('input:not(:disabled),button:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')?.focus();
    }, 0);
    if (current && restoreSelection.current) {
      const selection = restoreSelection.current; restoreSelection.current = null;
      try { current.view.dispatch(current.state.tr.setSelection(Selection.fromJSON(current.state.doc, selection))); } catch {}
      if (restoreFocus.current && !document.querySelector('[role="dialog"]')) current.view.dom.focus({ preventScroll: true });
      restoreFocus.current = true;
    }
    if (current && (restoreScroll.current !== null || revealRestoredCaret.current)) {
      const top = restoreScroll.current, reveal = revealRestoredCaret.current;
      restoreScroll.current = null; revealRestoredCaret.current = false;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (editorRef.current !== current) return;
        const scroller = current.view.dom.closest('.writing-scroll');
        if (!scroller) return;
        if (top !== null) scroller.scrollTop = top;
        if (!reveal) return;
        try { revealEditorSelection(current); } catch {}
      }));
    }
  }
  function travelHistory(direction) {
    try {
      const result = applyHistory(projectRef.current, historyRef.current, direction, schema);
      if (!result) return;
      const scroller = editorRef.current?.view.dom.closest('.writing-scroll');
      restoreScroll.current = result.chapterId === activeId ? (scroller?.scrollTop ?? null) : null;
      revealRestoredCaret.current = true;
      dismiss(); projectRef.current = result.project; publishHistory(result.journal); setProject(result.project); setActiveId(result.chapterId); restoreSelection.current = result.selection; setEpoch(value => value + 1);
      tourRef.current?.emit(direction);
    } catch (error) { notify(errorText(error)); }
  }

  function revertAssistantEdit(entry) {
    try {
      const before = projectRef.current;
      const reverted = revertAssistantEntry(before, entry, schema);
      reverted.project = reconcileCommentChapters(reverted.project, schema);
      const history = recordProjectChange(historyRef.current, before, reverted.project, { label: 'Revert: ' + entry.label, revertsEntryId: entry.id });
      const next = { ...reverted.project, historySequence: history.sequence };
      dismiss(); projectRef.current = next; publishHistory(history); setProject(next);
      if (!next.chapters.some(item => item.id === activeId)) setActiveId(next.chapters[0].id);
      restoreSelection.current = null; setEpoch(value => value + 1);
      notify('Assistant edit reverted. You can undo this revert too.');
    } catch (error) { notify(errorText(error)); }
  }

  function acceptGhost(part = 'all') {
    const current = editorRef.current, item = current && ghostKey.getState(current.state);
    if (item?.kind === 'assessment') { rejectSuggestion(); return; }
    if (!item?.text) return;
    if (item.kind === 'revision') { acceptProposal(); return; }
    const accepted = part === 'word' ? item.text.match(/^\s*\S+\s*/)?.[0] || item.text : part === 'character' ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(item.text)][0].segment : item.text;
    const remainder = item.text.slice(accepted.length);
    const next = remainder ? { kind: 'completion', pos: item.pos + accepted.length, text: remainder } : null;
    let tr = closeHistory(current.state.tr).insertText(accepted, item.pos).setMeta(ghostKey, next).setMeta('assistAccept', true);
    tr.setSelection(TextSelection.create(tr.doc, item.pos + accepted.length));
    current.view.dispatch(tr); current.view.focus(); setGhost(next);
    tourRef.current?.emit('accepted', { mode: 'continue', part });
  }
  function acceptProposal() {
    const current = editorRef.current, proposal = proposalRef.current;
    if (!proposal || !current) return;
    if (JSON.stringify(current.getJSON()) !== proposal.originalDoc || projectRef.current.id !== proposal.projectId) { dismiss(); notify('The text changed. Request a fresh revision.'); return; }
    if (proposal.text === proposal.original) { rejectSuggestion(); return; }
    const { from, to, text } = proposal;
    proposalRef.current = null; setProposal(null);
    const preserved = revisionTransaction(current.state, from, to, text);
    if (preserved) { current.view.dispatch(preserved.setMeta(ghostKey, null).setMeta('assistAccept', true)); current.view.focus(); }
    else {
      current.view.dispatch(closeHistory(current.state.tr).setMeta(ghostKey, null));
      current.chain().focus().setTextSelection({ from, to }).insertContent(text.includes('\n') ? text.split('\n').map(p => ({ type: 'paragraph', content: p ? [{ type: 'text', text: p }] : undefined })) : { type: 'text', text, marks: current.state.doc.resolve(from).marks().map(m => m.toJSON()) }).run();
    }
    tourRef.current?.emit('accepted', { mode: proposal.mode });
    setGhost(null); rejected.current = []; notify('Revision applied. Use Undo to revert this change.');
  }
  function chooseOption(index) {
    const previous = proposalRef.current, current = editorRef.current;
    if (!previous?.alternatives?.length || !current || current.isDestroyed) return;
    const activeOption = (index + previous.alternatives.length) % previous.alternatives.length, text = previous.alternatives[activeOption].text;
    const next = { ...previous, activeOption, text, changesStructure: proposalChangesStructure(current.state, previous.from, previous.to, text) };
    proposalRef.current = next; setProposal(next);
    const item = { kind: 'revision', pos: next.to, from: next.from, to: next.to, text, alternatives: true };
    current.view.dispatch(current.state.tr.setMeta(ghostKey, item)); setGhost(item);
  }
  async function askAI(mode, customInstruction = instruction, retry = false, vibe = '') {
    if (tracking) { notify('Turn off text tracking before using writing assistance.'); return; }
    if (mode === 'chat') { await askAgent(customInstruction); return; }
    const current = editorRef.current, settings = prefsRef.current;
    const selectionRequest = ['correct', 'rewrite'].includes(mode);
    if (!settings.enabled) { setModal({ type: 'settings', tab: 'connections' }); return; }
    if (!current || requestRef.current) return;
    await dismiss(); setAiError('');
    if (transition.current || current.isDestroyed || editorRef.current !== current || requestRef.current) return;
    const { from, to } = current.state.selection;
    if (['correct', 'rewrite'].includes(mode) && from === to) { notify('Select a word, sentence, or passage first.'); return; }
    const selected = current.state.doc.textBetween(from, to, '\n', '\n');
    const before = current.state.doc.textBetween(0, from, '\n', '\n');
    const after = current.state.doc.textBetween(to, current.state.doc.content.size, '\n', '\n');
    const id = uid(), originalDoc = JSON.stringify(current.getJSON()), projectId = projectRef.current.id;
    const selectionInstruction = mode === 'rewrite' && vibe ? [customInstruction, `Author's desired vibe for this selection: ${vibe}\nUse this to guide tone, imagery, emphasis, and viewpoint while preserving the selected text's meaning and fitting its surrounding sentence. Do not insert the instruction itself into the replacement.`].filter(Boolean).join('\n\n') : customInstruction;
    const request = { id, mode, before, after: mode === 'continue' ? '' : after, selection: selected, instruction: selectionInstruction, words: Number(settings.predictionWords), contextWords: settings.contextWords, language: projectRef.current.language || settings.language, nativeLanguage: settings.nativeLanguage || '', references: (projectRef.current.references || []).filter(r => r.enabled !== false), style: projectRef.current.style || '', history: rejected.current, conversation: mode === 'chat' ? messages.slice(-8).map(m => ({ role: m.role, text: m.text })) : [] };
    const pending = { id, mode, from, to, originalDoc, originalNode: current.state.doc, projectId };
    if (lastRequest.current && (lastRequest.current.mode !== mode || lastRequest.current.from !== from || lastRequest.current.to !== to || lastRequest.current.selected !== selected || lastRequest.current.projectId !== projectId || lastRequest.current.chapterId !== activeId)) { rejected.current = []; request.history = []; }
    requestRef.current = pending; lastRequest.current = { mode, instruction: customInstruction, vibe, from, to, selected, projectId, chapterId: activeId }; setBusy(mode);
    if (mode === 'chat') setPanel('assist');
    else current.view.dispatch(current.state.tr.setMeta(ghostKey, { kind: 'loading', pos: mode === 'continue' ? from : to }));
    if (mode === 'chat') { if (!customInstruction.trim()) { setBusy(null); requestRef.current = null; return; } setMessages(prev => [...prev, { id, role: 'user', text: customInstruction }]); setInstruction(''); }
    try {
      const response = await api.generate({ ...request, ...(selectionRequest ? { alternatives: true } : {}) });
      const alternatives = selectionRequest ? (response?.alternatives || [{ text: response, rating: null }]).filter(item => item.text !== selected) : null;
      const currentRating = selectionRequest ? response?.currentRating : null;
      const text = selectionRequest ? alternatives[0]?.text || selected : response;
      if (requestRef.current !== pending) return;
      if (mode === 'chat') setMessages(prev => [...prev, { id: uid(), role: 'assistant', text }]);
      else {
        if (current.isDestroyed || editorRef.current !== current || projectRef.current.id !== projectId) return;
        if (mode === 'continue') {
          const prefix = before && !/[\s([{\/]$/.test(before) && !/^[\s.,!?;:’”)}\]%]/.test(text) ? ' ' : '';
          const typed = appendedDuringRequest(pending, current), whole = prefix + text;
          if (typed === null || !whole.startsWith(typed)) { current.view.dispatch(current.state.tr.setMeta(ghostKey, null)); scheduleContinuous(); return; }
          const remaining = whole.slice(typed.length);
          const item = remaining ? { kind: 'completion', pos: current.state.selection.from, text: remaining } : null;
          current.view.dispatch(current.state.tr.setMeta(ghostKey, item)); setGhost(item);
          if (item) tourRef.current?.emit('suggestion', { mode });
        } else {
          if (JSON.stringify(current.getJSON()) !== originalDoc || current.state.selection.from !== from || current.state.selection.to !== to) return;
          if (text === selected && currentRating == null) { current.view.dispatch(current.state.tr.setMeta(ghostKey, null)); notify('No changes suggested for this selection.'); tourRef.current?.emit('no-change', { mode }); }
          else {
            const item = { kind: text === selected ? 'assessment' : 'revision', pos: to, from, to, text: text === selected ? '' : text, alternatives: Boolean(alternatives) };
            const proposed = { text, alternatives, currentRating, suggestionKind: response?.kind, vibe, activeOption: 0, original: selected, from, to, originalDoc, projectId, mode, changesStructure: proposalChangesStructure(current.state, from, to, text) };
            proposalRef.current = proposed; setProposal(proposed);
            current.view.dispatch(current.state.tr.setMeta(ghostKey, item)); setGhost(item.text ? item : null);
            if (text === selected) tourRef.current?.emit('no-change', { mode });
          }
        }
      }
    } catch (error) { if (requestRef.current === pending) { setAiError(errorText(error)); notify(errorText(error)); } }
    finally { if (requestRef.current === pending) { requestRef.current = null; setBusy(null); if (!current.isDestroyed && ghostKey.getState(current.state)?.kind === 'loading') current.view.dispatch(current.state.tr.setMeta(ghostKey, null)); } }
  }
  async function askAgent(text) {
    if (tracking) { notify('Turn off text tracking before using the writing assistant.'); return; }
    if (!text.trim() || requestRef.current) return;
    if (!prefsRef.current.enabled) { setModal({ type: 'settings', tab: 'connections' }); return; }
    const tabIdWhenAsked = workspaceRef.current.activeId;
    await dismiss(); setAiError('');
    if (transition.current || workspaceRef.current.activeId !== tabIdWhenAsked || requestRef.current) return;
    let baseline = normalizeProjectChats(projectRef.current);
    let selected = getActiveChat(baseline);
    if (!selected) {
      const created = withNewChat(baseline);
      if (!created.chat) { notify(`A project can keep up to ${MAX_CHATS} chats.`); return; }
      baseline = created.project; selected = created.chat;
    }
    if (selected.messages.length >= MAX_CHAT_MESSAGES - 1) { notify(`This chat has reached ${MAX_CHAT_MESSAGES.toLocaleString()} messages. Start a new chat to continue.`); return; }
    const current = editorRef.current, id = uid(), tabId = workspaceRef.current.activeId, chapterId = activeId, chatId = selected.id;
    const userMessage = { id, role: 'user', text, createdAt: new Date().toISOString() }, originMessages = [...selected.messages, userMessage];
    baseline = withChatMessages(baseline, chatId, originMessages);
    const pending = { id, mode: 'chat', tabId, chatId, projectId: baseline.id, projectTitle: baseline.title, chapterId };
    requestRef.current = pending; setBusy('chat'); setPanel('assist'); setAgentActivity([]);
    publishChatProject(baseline, chatId);
    cacheTab(tabId, { projectId: baseline.id, chatId, chat: getActiveChat(baseline), messages: originMessages, agentActivity: [], unread: false }); setInstruction('');
    try {
      const agentProject = { ...baseline, chats: [], activeChatId: null };
      const result = await api.runAgent({ id, project: agentProject, instruction: text, activeChapterId: chapterId, selection: current && !current.state.selection.empty ? { chapterId, from: current.state.selection.from, to: current.state.selection.to } : undefined, conversation: selected.messages.map(message => ({ role: message.role, text: message.text })) });
      if (requestRef.current !== pending) return;
      const activity = result.activity || [], originTabActive = !transition.current && workspaceRef.current.activeId === tabId;
      cacheTab(tabId, { agentActivity: activity });
      if (originTabActive) setAgentActivity(activity);
      if (!result.documentChanges?.length && !result.edits?.length && !result.chapterTitles?.length) {
        appendTabMessage(tabId, chatId, { id: uid(), role: 'assistant', text: result.message });
        cacheTab(tabId, { unread: !originTabActive });
        if (!originTabActive) notify(`The assistant finished in “${baseline.title}”.`);
        tourRef.current?.emit('chat-finished');
        return;
      }
      const applied = await applyAgentResult(baseline, result, schema);
      if (requestRef.current !== pending) return;
      const originActiveAfterValidation = !transition.current && workspaceRef.current.activeId === tabId;
      if (!originActiveAfterValidation) {
        const messageId = uid();
        appendTabMessage(tabId, chatId, { id: messageId, role: 'assistant', text: result.message, pending: true });
        cacheTab(tabId, { pendingAgent: { baseline, result, instruction: text, chapterId, chatId, messageId }, unread: true });
        notify(`The assistant finished in “${baseline.title}”. Its edits will be applied when you return.`);
        tourRef.current?.emit('chat-finished');
        return;
      }
      let before = baseline, ready = applied;
      if (projectRef.current !== baseline) {
        before = projectRef.current;
        try { ready = rebaseAgentResult(baseline, before, applied, result); }
        catch (error) {
          const warning = errorText(error);
          appendTabMessage(tabId, chatId, { id: uid(), role: 'assistant', text: result.message, warning });
          setAiError(warning); notify(warning); return;
        }
      }
      if (ready.changeCount) {
        const history = recordProjectChange(historyRef.current, before, ready.project, { label: `AI: ${text.slice(0, 140)}`, chapterId });
        const next = { ...ready.project, historySequence: history.sequence, updatedAt: new Date().toISOString() };
        const liveEditor = editorRef.current;
        restoreSelection.current = liveEditor && !liveEditor.isDestroyed ? liveEditor.state.selection.toJSON() : null;
        projectRef.current = next; publishHistory(history); setProject(next);
        setActiveId(id => next.chapters.some(item => item.id === id) ? id : next.chapters[0].id);
        if (result.documentChanges?.some(change => change.kind === 'order')) restoreSelection.current = null;
        setEpoch(value => value + 1);
      }
      appendTabMessage(tabId, chatId, { id: uid(), role: 'assistant', text: result.message, edits: ready.changeCount, historyEntryId: ready.changeCount ? historyRef.current.entries.at(-1)?.id : null });
      tourRef.current?.emit('chat-finished');
    } catch (error) {
      if (requestRef.current === pending) {
        const detail = errorText(error), originIsActive = workspaceRef.current.activeId === tabId;
        appendTabMessage(tabId, chatId, { id: uid(), role: 'assistant', text: 'The assistant could not complete this request.', warning: detail });
        cacheTab(tabId, { unread: !originIsActive });
        if (originIsActive) setAiError(detail); else notify(`The assistant request in “${baseline.title}” needs attention.`);
      }
    }
    finally { if (requestRef.current === pending) { requestRef.current = null; setBusy(null); } }
  }
  function rejectSuggestion() {
    const item = proposalRef.current, current = editorRef.current, text = item?.text || (current && !current.isDestroyed ? ghostKey.getState(current.state)?.text : '');
    if (text) rejected.current = [...rejected.current, ...(item?.alternatives?.map(option => option.text) || [text])].slice(-6);
    if (text || requestRef.current) tourRef.current?.emit('dismissed');
    dismiss();
    if (item && editorRef.current && JSON.stringify(editorRef.current.getJSON()) === item.originalDoc) editorRef.current.chain().focus().setTextSelection({ from: item.from, to: item.to }).run();
  }
  function retryAI(vibe) {
    const last = lastRequest.current;
    const nextVibe = typeof vibe === 'string' ? vibe.trim() : last?.vibe || '';
    rejectSuggestion(); if (last) setTimeout(() => askAI(last.mode, last.instruction, true, nextVibe), 0);
  }
  function scheduleContinuous() {
    clearTimeout(continuousTimer.current);
    if (tourRef.current?.session?.projectId === projectRef.current?.id) return;
    if (prefsRef.current.enabled && prefsRef.current.continuous) continuousTimer.current = setTimeout(() => {
      if (editorRef.current?.isFocused && editorRef.current.state.selection.empty && !requestRef.current) actionRef.current.askAI('continue');
    }, 1200);
  }
  const actionRef = useRef(), settingsCommand = useRef(null);
  actionRef.current = { askAI, acceptGhost, dismiss, rejectSuggestion, saveNamed, saveLocal, command: handleCommand, updatePrefs, travelHistory, encodeNative, chooseOption, rememberTab, openExternalFiles, prepareEditorMenu, runEditorMenuAction };
  useEffect(() => {
    if (!pendingTabCommand || switching || transition.current) return;
    if (workspace.activeId !== pendingTabCommand.id || namedSave.current || document.querySelector('[role="dialog"]')) { setPendingTabCommand(null); return; }
    // Wait for the destination editor and fresh render closures before using
    // its path, binding, selection and history in the existing document actions.
    if (!editor || editor.isDestroyed || editor.storage.wraiterContext?.projectId !== project?.id) return;
    setPendingTabCommand(null);
    actionRef.current.command(pendingTabCommand.command);
  }, [pendingTabCommand, switching, workspace.activeId, editor, project?.id]);
  useEffect(() => {
    if (!api?.onEditorMenu) return;
    const stopRequest = api.onEditorMenu(request => actionRef.current.prepareEditorMenu(request));
    const stopAction = api.onEditorMenuAction(action => actionRef.current.runEditorMenuAction(action));
    return () => { stopRequest(); stopAction(); };
  }, []);
  const onEditorAction = useCallback(action => {
    if (action.startsWith('ai-grammar:')) { aiGrammarRef.current?.open(action.slice(11)); return; }
    if (action === 'toolbar-refresh') { refreshToolbar(x => x + 1); return; }
    if (action === 'undo' || action === 'redo') { actionRef.current.travelHistory(action); return; }
    if (action === 'tracking-blocked' || action.startsWith('edit-note:') || action.startsWith('review-change:')) { actionRef.current.command(action); return; }
    if (action === 'page-break' || action.startsWith('comment:') || action.startsWith('open-link:')) { actionRef.current.command(action); return; }
    if (action === 'option-next' || action === 'option-previous') { actionRef.current.chooseOption((proposalRef.current?.activeOption || 0) + (action === 'option-next' ? 1 : -1)); return; }
    if (action === 'accept') actionRef.current.acceptGhost();
    if (action === 'accept-word') actionRef.current.acceptGhost('word');
    if (action === 'accept-character') actionRef.current.acceptGhost('character');
    if (action === 'dismiss') actionRef.current.rejectSuggestion();
    if (['continue', 'rewrite', 'correct'].includes(action)) actionRef.current.askAI(action);
  }, []);
  function onContentChanged(content, current, transaction, options = {}) {
    setTrackingIssue('');
    rememberContentWordCount(content, options.wordCount);
    setProposal(null); setGhost(ghostKey.getState(current.state)?.text ? ghostKey.getState(current.state) : null);
    if (requestRef.current && requestRef.current.mode !== 'chat' && appendedDuringRequest(requestRef.current, current) === null) dismiss();
    const before = projectRef.current;
    const next = reconcileCommentChapters({ ...before, updatedAt: new Date().toISOString(), chapters: before.chapters.map(chapter => chapter.id === activeId ? { ...chapter, content } : chapter) }, current.schema, { chapterId: activeId, activeDoc: current.state.doc });
    try {
      let history;
      try { history = recordTransaction(historyRef.current, { chapterId: activeId, transaction, beforeProject: before, afterProject: next, appendedTransactions: options.appendedTransactions || [], label: transaction.getMeta('historyLabel') || (transaction.getMeta('assistAccept') ? 'Accept AI suggestion' : undefined) }); }
      catch { history = recordProjectChange(historyRef.current, before, next, { label: 'Edit chapter', chapterId: activeId }); }
      next.historySequence = history.sequence; projectRef.current = next; publishHistory(history); setProject(next);
    } catch (error) { projectRef.current = next; setProject(next); setSaveError(errorText(error)); notify(errorText(error)); }
    if (!transaction.getMeta('assistAccept') && !transaction.getMeta(ignoredAIGrammarHint)) scheduleContinuous();
  }
  function onEditorSelection() {
    const current = editorRef.current;
    const item = current && !current.isDestroyed ? ghostKey.getState(current.state) : null;
    setGhost(item?.text ? item : null);
    if (!item && !requestRef.current) setProposal(null);
    if (requestRef.current && requestRef.current.mode !== 'chat' && appendedDuringRequest(requestRef.current, current) === null) dismiss();
  }
  function showReview(id = null) { setFocus(false); setPanel('review'); if (id) setActiveRevision(id); }
  function trackingBlocked() { setTrackingIssue('This action needs recording to be stopped. Pending edits will stay available to accept or reject.'); showReview(); }
  function toggleTracking() {
    if (requestRef.current || transition.current || namedSave.current) return;
    dismiss(); const next = !tracking;
    if (editorRef.current && !editorRef.current.isDestroyed) editorRef.current.view.dispatch(editorRef.current.state.tr.setMeta(trackModeKey, next));
    setTracking(next); setTrackingIssue(''); showReview();
  }
  function showNote(kind, pos) {
    if (requestRef.current || transition.current || namedSave.current) return;
    if (tracking) { trackingBlocked(); return; }
    const target = Number.isInteger(pos) ? captureNoteAt(editorRef.current, pos) : captureNoteTarget(editorRef.current);
    if (target) setModal({ type: 'note', target: !target.node && kind ? { ...target, kind } : target });
  }
  function showParagraphLayout() {
    if (requestRef.current || transition.current || namedSave.current) return;
    if (tracking) { trackingBlocked(); return; }
    const target = captureParagraphLayout(editorRef.current, projectRef.current);
    if (target) setModal({ type: 'tab-stops', target });
    else notify('Place the cursor in a paragraph or select paragraphs first.');
  }
  function reviewEdits(changes, accept) {
    const current = editorRef.current;
    const result = reviewProjectChanges(projectRef.current, changes, accept, schema, activeId, current && !current.isDestroyed ? current.state.selection.toJSON() : null);
    commitProjectBatch(result.project, `${accept ? 'Accept' : 'Reject'} ${changes.length === 1 ? 'tracked edit' : changes.length + ' tracked edits'}`, activeId, result.selection);
    setTrackingIssue('');
    setActiveRevision(null); notify(`${accept ? 'Accepted' : 'Rejected'} ${changes.length} ${changes.length === 1 ? 'edit' : 'edits'}. Use Undo to revert this change.`);
  }
  function handleCommand(command) {
    if (!projectRef.current) return;
    if (isWeb && command === 'privacy') { api.openLink(new URL('/privacy.html', location.origin).href).catch(error => notify(errorText(error))); return; }
    if (command === 'git-history-updated') { if (panel === 'history') loadGitHistory(); return; }
    if (command.startsWith('continuation-notice:')) {
      try {
        const notice = JSON.parse(command.slice(20)), pending = requestRef.current;
        if (pending?.mode === 'continue' && pending.id === notice.requestId && typeof notice.message === 'string' && notice.message.trim()) {
          const message = notice.message.trim().slice(0, 2000);
          setContinuationNotices(previous => previous.includes(message) ? previous : [...previous, message].slice(-4));
        }
      } catch {}
      return;
    }
    if (command.startsWith('agent-progress:')) {
      try {
        const activity = JSON.parse(command.slice(15)), pending = requestRef.current;
        if (pending?.id === activity.requestId) {
          const merge = previous => previous.some(item => item.id === activity.id) ? previous.map(item => item.id === activity.id ? activity : item) : [...previous, activity];
          const cached = tabCache.current.get(pending.tabId) || {};
          cacheTab(pending.tabId, { agentActivity: merge(cached.agentActivity || []) });
          if (workspaceRef.current.activeId === pending.tabId) setAgentActivity(merge);
        }
      } catch {}
      return;
    }
    if (command.startsWith('reference-warning:')) { notify(command.slice(18)); return; }
    if (modal?.type === 'settings') { settingsCommand.current?.(command); return; }
    if (transition.current) return;
    if (['toggle-tracking', 'review-changes', 'insert-footnote', 'insert-endnote', 'document-notes', 'paragraph-layout', 'insert-tab'].includes(command) && (requestRef.current || namedSave.current || document.querySelector('[role="dialog"]'))) return;
    if (command.startsWith('open-link:')) { api.openLink(command.slice(10)).catch(error => notify(errorText(error))); return; }
    if (command.startsWith('review-change:')) { showReview(command.slice(14)); return; }
    if (command.startsWith('edit-note:')) { showNote(null, Number(command.slice(10))); return; }
    if (command === 'tracking-blocked') { trackingBlocked(); return; }
    if (command.startsWith('comment:')) { setActiveCommentId(command.slice(8)); showComments(); return; }
    if (document.querySelector('[role="dialog"]') && (command.startsWith('open-recent:') || ['new', 'open', 'close-tab', 'next-tab', 'previous-tab', 'save', 'save-copy', 'refresh-file', 'locate-file', 'export', 'proofread', 'statistics'].includes(command))) return;
    if (command.startsWith('open-recent:')) { openDocument(command.slice(12)); return; }
    if (['setup', 'tutorial', 'about', 'privacy', 'report-ai'].includes(command)) { setModal({ type: command }); return; }
    if (command === 'proofreading-connection') { setModal({ type: 'settings', tab: 'connections', task: 'proofread' }); return; }
    if (command.startsWith('settings-')) { setModal({ type: 'settings', tab: command.slice(9) }); return; }
    const numberingKey = { 'toggle-row-numbers': 'showRowNumbers', 'toggle-page-numbers': 'showPageNumbers', 'toggle-paragraph-numbers': 'showParagraphNumbers' }[command];
    if (numberingKey) { updatePrefs({ [numberingKey]: !prefsRef.current[numberingKey] }); return; }
    if (command === 'toggle-spellcheck') { updatePrefs({ spellcheck: !prefsRef.current.spellcheck }); return; }
    const current = editorRef.current;
    function showPanel(name) {
      setFocus(false);
      if (isWeb && window.matchMedia('(max-width: 760px)').matches) setLeftOpen(false);
      setPanel(name);
    }
    const actions = {
      'writing-menu': () => setModal({ type: 'web-menu' }),
      library: () => api.openLibrary?.(), 'formatting-toolbar': () => { setFocus(false); setMobileTools(value => !value); },
      'add-chapter': addChapter, 'insert-image': () => insertPickedImage(current, () => api.image()),
      'insert-table': () => setModal({ type: 'table' }), 'rename-manuscript': () => setModal({ type: 'rename' }),
      templates: () => setModal({ type: 'templates' }), 'named-styles': () => setModal({ type: 'named-styles' }),
      'case-menu': () => setModal({ type: 'change-case' }),
      'references-panel': () => showPanel('references'), 'notes-panel': () => showPanel('notes'),
      'toggle-tracking': toggleTracking, 'review-changes': () => showReview(),
      'insert-footnote': () => showNote('footnote'), 'insert-endnote': () => showNote('endnote'),
      'document-notes': () => setModal({ type: 'document-notes' }), 'paragraph-layout': showParagraphLayout,
      'insert-tab': () => { if (current && !current.isDestroyed) { const { from, to } = current.state.selection; const tr = tracking ? suggestText(current.state, from, to, '\t') : current.state.tr.insertText('\t', from, to); if (tr) { current.view.dispatch(tr); current.commands.focus(); } else trackingBlocked(); } },
      new: createNew, open: () => openDocument(), save: () => saveNamed(), 'save-copy': () => saveNamed(true), 'refresh-file': () => reloadDocument(), 'locate-file': () => reloadDocument(true), export: () => openExport(), print: () => openExport('print'),
      'close-tab': () => closeProject(), 'next-tab': () => cycleProject(1), 'previous-tab': () => cycleProject(-1),
      'zoom-in': () => stepDocumentZoom(1), 'zoom-out': () => stepDocumentZoom(-1), 'zoom-reset': () => setDocumentZoom(100),
      'edit-link': editLink, 'open-link': () => { const href = current?.getAttributes('link').href; if (href) api.openLink(href).catch(error => notify(errorText(error))); }, 'remove-link': () => editorCommand(chain => chain.extendMarkRange('link').unsetLink()),
      'clear-recents': async () => { try { setRecents(await api.clearRecents()); } catch (error) { notify(errorText(error)); } },
      recent: async () => { setRecents(await api.getRecents()); setModal({ type: 'recent' }); }, reveal: () => api.reveal(),
      undo: () => travelHistory('undo'), redo: () => travelHistory('redo'), 'select-all': () => current?.chain().focus().selectAll().run(),
      'split-chapter': divideChapter,
      find: openSearch, replace: openSearch, 'find-next': () => nextSearchResult(1), 'find-previous': () => nextSearchResult(-1), 'close-search': closeSearch, 'go-paragraph': () => { if (current && !current.isDestroyed && !requestRef.current && !document.querySelector('[role="dialog"]')) setModal({ type: 'go-paragraph' }); }, 'image-properties': showImageProperties, focus: () => { setFocus(value => !value); tourRef.current?.emit('focus'); }, 'toggle-outline': () => { setFocus(false); setLeftOpen(value => !value); },
      'toggle-assistant': () => { setFocus(false); setPanel(value => value === 'assist' ? null : 'assist'); }, 'page-view': async () => { await updatePrefs({ pageMode: prefsRef.current.pageMode === 'pages' ? 'continuous' : 'pages' }); tourRef.current?.emit('page-view'); }, 'page-break': () => { dismiss(); if (!insertPageBreak(current)) notify('Place the cursor in a paragraph to insert a page break.'); }, history: () => setPanel('history'), snapshot: () => createSnapshot(),
      complete: () => askAI(current?.state.selection.empty ? 'continue' : 'rewrite'), correct: () => askAI('correct'), rewrite: () => askAI('rewrite'), accept: () => acceptGhost(), dismiss: () => rejectSuggestion(),
      comments: () => showComments(), 'add-comment': () => showComments(true), 'copy-format': copyFormat, 'paste-format': pasteFormat, 'clear-format': clearFormatting,
      'context-assistant': () => { setFocus(false); setPanel('assist'); setAssistantFocus(value => value + 1); }, 'stop-ai': () => dismiss(),
      'personal-dictionary': () => setModal({ type: 'personal-dictionary' }),
      'page-setup': () => setModal({ type: 'page-setup' }), proofread: () => setModal({ type: 'proofread' }), 'local-grammar': () => setModal({ type: 'local-grammar' }), thesaurus: () => setModal({ type: 'thesaurus', word: current && !current.isDestroyed ? current.state.doc.textBetween(current.state.selection.from, current.state.selection.to, ' ') : '' }), statistics: () => setModal({ type: 'statistics' }),
      'toggle-ai': () => { dismiss(); updatePrefs({ enabled: !prefsRef.current.enabled }); }, 'toggle-continuous': () => updatePrefs({ continuous: !prefsRef.current.continuous })
    };
    actions[command]?.();
  }
  useEffect(() => {
    const onKey = event => {
      if (event.defaultPrevented || event.target?.closest?.('[role="menu"]') || document.querySelector('[role="dialog"]')) return;
      const pressed = shortcutFromEvent(event), keys = { ...DEFAULT_HOTKEYS, ...prefsRef.current.hotkeys };
      if (!pressed) return;
      const documentKeys = { commands: 'writing-menu', find: 'find', replace: 'replace', findNext: 'find-next', findPrevious: 'find-previous', goParagraph: 'go-paragraph', insertLink: 'edit-link', zoomIn: 'zoom-in', zoomOut: 'zoom-out', zoomReset: 'zoom-reset' };
      const action = Object.keys(documentKeys).find(key => keys[key] && keys[key] === pressed);
      if (action) { event.preventDefault(); actionRef.current.command(documentKeys[action]); return; }
      if (pressed === keys.toggleAI) { event.preventDefault(); actionRef.current.command('toggle-ai'); }
      if (pressed === keys.toggleContinuous) { event.preventDefault(); actionRef.current.command('toggle-continuous'); }
      if (pressed === 'Escape') actionRef.current.command('close-search');
      if ((macKeyboard ? event.metaKey : event.ctrlKey) && event.key === '+' && keys.zoomIn === DEFAULT_HOTKEYS.zoomIn) { event.preventDefault(); actionRef.current.command('zoom-in'); }
    };
    let lastWheel = 0;
    const onWheel = event => {
      if (!(event.ctrlKey || (macKeyboard && event.metaKey)) || !event.target.closest?.('.writing-scroll') || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      if (event.deltaY && performance.now() - lastWheel > 90) { lastWheel = performance.now(); actionRef.current.command(event.deltaY < 0 ? 'zoom-in' : 'zoom-out'); }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('wheel', onWheel, { passive: false });
    const stop = api?.onCommand(async command => {
      if (command === 'close-request') {
        await tourRef.current?.flush();
        await namedSaveCompletion.current;
        await transition.current;
        if (!projectRef.current) { await pendingSave.current; await api.finishClose(); return; }
        clearTimeout(autosaveTimer.current); actionRef.current.dismiss();
        try { await actionRef.current.saveLocal(); } catch {}
        await pendingSave.current;
        await actionRef.current.rememberTab().catch(error => notify(errorText(error)));
        const captured = projectRef.current;
        let payload = null;
        try { payload = await actionRef.current.encodeNative(captured); } catch {}
        // A failed office encoder can still close after the main process
        // durably stages recovery with the existing source left in place.
        api.finishClose(captured, payload, historyRef.current?.events.slice(persistedHistory.current.get(captured?.id) || 0) || []);
      }
      else if (command === 'external-files-pending') actionRef.current.openExternalFiles();
      else actionRef.current.command(command);
    });
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('wheel', onWheel); stop?.(); };
  }, []);
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(searchKey, { query: searchOpen ? query : '', ...searchOptions }).setMeta('addToHistory', false)); }, [editor, query, searchOpen, searchOptions]);
  const liveSearchDoc = editor && !editor.isDestroyed && editor.storage.wraiterContext?.projectId === project?.id && editor.storage.wraiterContext?.chapterId === activeId ? editor.state.doc : null;
  const searchResults = useMemo(() => searchOpen && query && project ? findManuscriptMatches(project, query, { ...searchOptions, scope: searchScope, chapterId: activeId, schema, activeDoc: liveSearchDoc }) : [], [searchOpen, project?.chapters, query, searchOptions, searchScope, activeId, liveSearchDoc]);
  function openSearch() {
    if (document.querySelector('[role="dialog"]')) return;
    const current = editorRef.current;
    if (current?.isFocused && !current.state.selection.empty) {
      const { from, to } = current.state.selection, selected = current.state.doc.textBetween(from, to, '\n', '\n');
      if (selected.trim()) { setQuery(selected); if (selected !== query) setActiveSearchId(null); }
    }
    setSearchOpen(true); setSearchFocus(value => value + 1);
  }
  function closeSearch() { if (!searchOpen) return; setSearchOpen(false); editorRef.current?.view.dom.focus({ preventScroll: true }); }
  function goToParagraph(number) {
    const current = editorRef.current;
    if (!current || current.isDestroyed || requestRef.current || transition.current) return;
    const paragraph = Number.isSafeInteger(number) && number >= 1 ? paragraphLocations(current.state.doc)[number - 1] : null;
    if (!paragraph) { notify('That paragraph no longer exists. Enter a different number.'); return; }
    setModal(null); current.chain().focus().setTextSelection(paragraph.from).scrollIntoView().run();
  }
  function nextSearchResult(direction) {
    if (!query) { openSearch(); return; }
    if (requestRef.current || document.querySelector('[role="dialog"]')) return;
    // Keep the last query for F3, but avoid searching a whole novel on every
    // keystroke while Find is closed. Repeat searches run only on request.
    const results = searchOpen ? searchResults : findManuscriptMatches(projectRef.current, query, { ...searchOptions, scope: searchScope, chapterId: activeId, schema, activeDoc: liveSearchDoc });
    if (!results.length) return;
    const index = results.findIndex(result => result.id === activeSearchId);
    const next = index < 0 ? direction > 0 ? 0 : results.length - 1 : (index + direction + results.length) % results.length;
    activateSearchResult(results[next], { focusEditor: !document.activeElement?.closest('.manuscript-search-panel') });
  }
  function navigatePassage(chapterId, range, { focusEditor = true } = {}) {
    if (transition.current || !range || !projectRef.current.chapters.some(item => item.id === chapterId)) return;
    if (requestRef.current?.mode !== 'chat') dismiss();
    const current = editorRef.current;
    if (chapterId === activeId && current && !current.isDestroyed) {
      const chain = current.chain(); if (focusEditor) chain.focus(); chain.setTextSelection(range).scrollIntoView().run();
      // ProseMirror skips scrolling when Find owns the DOM selection. Reveal
      // the logical passage explicitly without moving focus from its input.
      if (!focusEditor) revealEditorSelection(current);
    }
    else {
      restoreSelection.current = { type: 'text', anchor: range.from, head: range.to };
      restoreFocus.current = focusEditor;
      restoreScroll.current = null; revealRestoredCaret.current = true; setActiveId(chapterId); setRenameId(null);
    }
  }
  function activateSearchResult(result, options) { setActiveSearchId(result.id); navigatePassage(result.chapterId, result, options); }
  function showImageProperties() { const image = selectedImage(editorRef.current); if (image && !requestRef.current && !namedSave.current) setModal({ type: 'image-properties', image }); }
  function editLink() {
    const current = editorRef.current;
    if (!current || current.isDestroyed || requestRef.current || namedSave.current || document.querySelector('[role="dialog"]')) return;
    setModal({ type: 'link', value: current.getAttributes('link').href || '', editor: current, doc: current.state.doc, selection: current.state.selection.toJSON() });
  }
  function applyLink(href, remove = false) {
    const current = editorRef.current;
    if (current !== modal.editor || current?.isDestroyed || current.state.doc !== modal.doc) { notify('The passage changed. Close this dialog and select it again.'); return; }
    try {
      if (!remove) { const url = new URL(href); if (!['http:', 'https:', 'mailto:'].includes(url.protocol) || /[\x00-\x20]/.test(href) || (!url.pathname && url.protocol === 'mailto:') || url.username || url.password) throw new Error('Use a valid http://, https:// or mailto: address.'); }
      current.view.dispatch(current.state.tr.setSelection(Selection.fromJSON(current.state.doc, modal.selection)).setMeta('addToHistory', false));
      editorCommand(chain => remove ? chain.extendMarkRange('link').unsetLink() : chain.extendMarkRange('link').setLink({ href })); setModal(null);
    } catch (error) { notify(errorText(error)); }
  }
  function commitProjectBatch(nextProject, label, chapterId = activeId, selection = null) {
    const before = projectRef.current, current = editorRef.current;
    if (transition.current || requestRef.current || nextProject.id !== before.id || nextProject.historySequence !== before.historySequence) throw new Error('The manuscript changed. Review the operation and try again.');
    nextProject = reconcileCommentChapters(nextProject, schema);
    const selectionBefore = current && !current.isDestroyed ? current.state.selection.toJSON() : null;
    const selectionAfter = selection ? selection.type ? selection : { type: 'text', anchor: selection.from, head: selection.to } : selectionBefore;
    const history = recordProjectChange(historyRef.current, before, nextProject, { label, chapterId: activeId, chapterIdAfter: chapterId, selectionBefore, selectionAfter });
    if (history === historyRef.current) return;
    const next = { ...nextProject, historySequence: history.sequence, updatedAt: new Date().toISOString() };
    const documentChanged = chapterId !== activeId || before.chapters.find(item => item.id === activeId)?.content !== next.chapters.find(item => item.id === activeId)?.content;
    dismiss(); projectRef.current = next; publishHistory(history); setProject(next);
    if (documentChanged) { restoreSelection.current = selectionAfter; restoreScroll.current = chapterId !== activeId ? 0 : editorRef.current?.view.dom.closest('.writing-scroll')?.scrollTop ?? null; setActiveId(chapterId); setEpoch(value => value + 1); }
  }
  function replaceSearchResults(results, value, preview = false) {
    try {
      if (preview && results !== searchResults) throw new Error('The manuscript changed after this preview. Preview the replacements again.');
      const result = replaceManuscriptMatches(projectRef.current, results, value, { schema });
      if (!result.count) return true;
      if (!result.changes.length) { notify('No changes needed: the matched text already equals the replacement.'); return true; }
      const current = editorRef.current, changed = result.changes.find(item => item.chapterId === activeId);
      const selection = current && !current.isDestroyed && changed ? current.state.selection.map(changed.doc, changed.mapping).toJSON() : null;
      commitProjectBatch(result.project, `Replace ${result.count} match${result.count === 1 ? '' : 'es'}`, activeId, selection);
      setActiveSearchId(null); notify(`Replaced ${result.count} match${result.count === 1 ? '' : 'es'}. Use Undo to revert this change.`);
      return true;
    } catch (error) { notify(errorText(error)); return false; }
  }
  function showComments(add = false) {
    setFocus(false); setPanel('comments');
    if (add) setCommentFocus(value => value + 1);
  }
  function navigateComment(comment, range) { setActiveCommentId(comment.id); navigatePassage(comment.chapterId, range); }
  async function prepareEditorMenu(request) {
    editorMenuRef.current = null;
    const current = editorRef.current, keyboard = request.source === 'keyboard';
    const target = request.target?.isConnected ? request.target : keyboard ? document.activeElement : document.elementFromPoint(request.x, request.y);
    const chapterId = target?.closest('[data-chapter-id]')?.dataset.chapterId, manuscript = projectRef.current;
    if (!externalBlocked.current && manuscript?.chapters.some(item => item.id === chapterId)) {
      editorMenuRef.current = { id: request.id, outlineChapter: chapterTarget(chapterId) };
      return { chapter: true, blocked: chapterActionsBlocked(), canDelete: manuscript.chapters.length > 1, canDuplicate: manuscript.chapters.length < MAX_CHAPTERS };
    }
    const tab = target?.closest('[data-project-tab]'), tabs = workspaceRef.current.tabs, tabIndex = tabs.findIndex(item => item.id === tab?.dataset.projectTab);
    if (tabIndex >= 0 && !document.querySelector('[role="dialog"]')) { editorMenuRef.current = { id: request.id, tabId: tabs[tabIndex].id }; return { tab: true, tabId: tabs[tabIndex].id, hasFile: !!(tabs[tabIndex].id === workspaceRef.current.activeId ? path : tabs[tabIndex].path), canMoveLeft: tabIndex > 0, canMoveRight: tabIndex < tabs.length - 1, canCloseOthers: tabs.length > 1, canMultitask: tabs[tabIndex].id !== workspaceRef.current.activeId, inMultitask: panesRef.current.length > 1 && panesRef.current.some(pane => pane.id === tabs[tabIndex].id), blocked: !!transition.current || namedSave.current || tabReordering.current }; }
    const targetPane = target?.closest('[data-pane-id]')?.dataset.paneId;
    if (targetPane && targetPane !== workspaceRef.current.activeId && !transition.current && !namedSave.current && !document.querySelector('[role="dialog"]')) {
      await switchProject(targetPane);
      if (workspaceRef.current.activeId !== targetPane) return null;
      await new Promise(resolve => requestAnimationFrame(resolve));
      return actionRef.current.prepareEditorMenu(request);
    }
    if (!current || current.isDestroyed || !current.isEditable || target?.closest('.manuscript') !== current.view.dom || transition.current || savingNamed || document.querySelector('[role="dialog"]')) return null;
    if (current.storage.wraiterContext?.projectId !== projectRef.current?.id || current.storage.wraiterContext?.chapterId !== activeId) return null;
    clearTimeout(continuousTimer.current);
    const grammarId = target.closest('[data-ai-grammar-id]')?.dataset.aiGrammarId;
    const localGrammarId = target.closest('[data-local-grammar-id]')?.dataset.localGrammarId;
    // Preserve a selection when clicking inside it. A click elsewhere moves the
    // cursor before any menu action, including the native clipboard roles.
    if (!keyboard) {
      const position = current.view.posAtCoords({ left: request.x, top: request.y })?.pos;
      const selected = current.state.selection;
      const image = target.closest('[data-image-node]');
      if (image) { const pos = current.view.posAtDOM(image, 0); if (current.state.doc.nodeAt(pos)?.type.name === 'image') current.view.dispatch(current.state.tr.setSelection(NodeSelection.create(current.state.doc, pos)).setMeta('addToHistory', false)); }
      else if (position != null && (position < selected.from || position > selected.to)) current.view.dispatch(current.state.tr.setSelection(Selection.near(current.state.doc.resolve(position))).setMeta('addToHistory', false));
    }
    current.view.focus();
    const selection = current.state.selection, undo = historyStatus(historyRef.current), shape = captureFormatting(current.state, docStyle), suggestion = ghostKey.getState(current.state);
    const clickedLink = target.closest('a[href]'), linkPosition = clickedLink && !keyboard ? current.view.posAtCoords({ left: request.x, top: request.y })?.pos : null;
    const grammarHint = aiGrammarRef.current?.available && !requestRef.current ? grammarHintForMenu(current.state, grammarId, keyboard) : null;
    const localHint = !requestRef.current ? localGrammarHintForMenu(current.state, localGrammarId, keyboard) : null;
    const localReplacements = localHint && !localHint.requiresChoice ? (localHint.alternatives || (typeof localHint.replacement === 'string' ? [localHint.replacement] : [])) : [];
    const localMenu = localHint && { category: localHint.category, requiresChoice: localHint.requiresChoice, scopeKind: localHint.scope?.kind, previews: localReplacements.map(replacement => grammarMenuPreview({ ...localHint, replacement })), canAdd: localHint.category === 'spelling' && /^\p{L}+(?:[’'-]\p{L}+)*$/u.test(localHint.original) && localHint.original.length <= 100 };
    editorMenuRef.current = { id: request.id, editor: current, projectId: projectRef.current.id, chapterId: activeId, doc: current.state.doc, selection: selection.toJSON(), linkPosition, linkHref: clickedLink?.getAttribute('href'), grammarHint, localHint, localReplacements, language: grammarKey.getState(current.state)?.language };
    const aiMenu = grammarHint && { ...grammarMenuPreview(grammarHint), kind: aiHintKind(grammarHint.category) };
    return { editor: true, ...(aiMenu && { grammarHint: aiMenu }), ...(localMenu && { localHint: localMenu }), hasImage: !!selectedImage(current), hasLink: !!clickedLink || current.isActive('link'), hasSelection: !selection.empty, hasTextSelection: !selection.empty && !!current.state.doc.textBetween(selection.from, selection.to, '\n', '\n').trim(), blocked: !!requestRef.current, canUndo: undo.canUndo, canRedo: undo.canRedo, canCopyFormatting: !!shape, canPasteFormatting: !!shape && !!formatting, canSplitChapter: !!chapterSplitPlan(current.state), aiEnabled: prefsRef.current.enabled, hasSuggestion: !!suggestion?.text && suggestion.kind !== 'loading' };
  }
  function runEditorMenuAction(action) {
    const context = editorMenuRef.current, current = editorRef.current;
    if (!context || context.id !== action?.id) return;
    editorMenuRef.current = null;
    if (context.outlineChapter) {
      if (chapterActionsBlocked() || externalBlocked.current) return;
      if (!isCurrentChapterTarget(context.outlineChapter)) { notify('The chapter is no longer available.'); return; }
      const { chapterId } = context.outlineChapter;
      if (action.command === 'chapter-rename') setRenameId(chapterId);
      else if (action.command === 'chapter-delete') openChapterDelete(chapterId);
      else if (action.command === 'chapter-duplicate') {
        try {
          const manuscript = projectRef.current, chapters = duplicateChapter(manuscript.chapters, chapterId, schema);
          if (chapters !== manuscript.chapters) commitProjectBatch({ ...manuscript, chapters }, 'Duplicate chapter');
        } catch (error) { notify(errorText(error)); }
      }
      return;
    }
    if (context.tabId) { if (['tab-multitask-left', 'tab-multitask-right', 'tab-multitask-remove', 'tab-save', 'tab-save-as', 'tab-export', 'tab-print', 'tab-history', 'tab-reveal', 'tab-copy-path', 'tab-copy-name', 'tab-close', 'tab-close-others', 'tab-close-right', 'tab-left', 'tab-right'].includes(action.command)) tabMenuAction(action.command, context.tabId); return; }
    if (transition.current || savingNamed || document.querySelector('[role="dialog"]') || current !== context.editor || current.isDestroyed || current.state.doc !== context.doc || projectRef.current.id !== context.projectId || activeId !== context.chapterId) { notify('The manuscript changed. Right-click the passage again.'); return; }
    if (action.command === 'apply-grammar-hint' || action.command === 'review-grammar-hint') {
      if (!context.grammarHint || requestRef.current) return;
      aiGrammarRef.current?.actOnHint(context.grammarHint, action.command === 'apply-grammar-hint' ? 'apply' : 'review'); return;
    }
    if (action.command === 'review-local-hint') { setModal({ type: 'local-grammar', hintId: context.localHint?.id }); return; }
    if (action.command === 'add-grammar-exception') {
      const checker = grammarKey.getState(current.state), hint = context.localHint;
      const fresh = checker?.hints.find(item => item.category === 'grammar' && item.id === hint?.id &&
        item.original === hint.original && item.replacement === hint.replacement && item.reason === hint.reason);
      if (!fresh || checker.language !== context.language || requestRef.current) { notify('The suggestion changed. Right-click it again.'); return; }
      addGrammarException(checker.language, fresh).catch(error => notify(errorText(error)));
      return;
    }
    if (action.command === 'ignore-local-hint' || action.command === 'ignore-local-matching') {
      const hint = context.localHint, fresh = grammarKey.getState(current.state)?.hints.find(item => item.id === hint?.id && item.original === hint.original);
      if (!fresh || requestRef.current) { notify('The passage changed. Right-click it again.'); return; }
      current.view.dispatch(current.state.tr.setMeta(grammarKey, { ignore: { ...fresh, all: action.command === 'ignore-local-matching' } }).setMeta('addToHistory', false));
      return;
    }
    if (action.command === 'add-local-word') {
      if (context.localHint?.category === 'spelling' && !requestRef.current) addPersonalWord(context.localHint.original).catch(error => notify(errorText(error)));
      return;
    }
    if (/^apply-local-hint-[0-4]$/.test(action.command)) {
      const hint = context.localHint, replacement = context.localReplacements?.[Number(action.command.at(-1))];
      const fresh = grammarKey.getState(current.state)?.hints.find(item => item.id === hint?.id && item.original === hint.original);
      if (!fresh || typeof replacement !== 'string' || !(fresh.alternatives || [fresh.replacement]).includes(replacement) || requestRef.current) { notify('The passage changed. Right-click it again.'); return; }
      try { current.view.dispatch(grammarCorrectionTransaction(current.state, { ...fresh, replacement })); current.view.focus(); }
      catch (error) { notify(errorText(error)); }
      return;
    }
    const commands = ['undo', 'redo', 'select-all', 'copy-format', 'paste-format', 'clear-format', 'add-comment', 'split-chapter', 'complete', 'rewrite', 'correct', 'context-assistant', 'accept', 'dismiss', 'stop-ai', 'toggle-ai', 'settings-connections', 'image-properties', 'open-link', 'edit-link', 'remove-link'];
    if (!commands.includes(action.command)) return;
    if (requestRef.current && !['stop-ai', 'settings-connections', 'open-link'].includes(action.command)) { notify('Wait for the current request to finish, or stop it first.'); return; }
    if (action.command === 'open-link' && context.linkHref) { api.openLink(context.linkHref).catch(error => notify(errorText(error))); return; }
    try {
      const selection = ['edit-link', 'remove-link'].includes(action.command) && context.linkPosition != null ? Selection.near(current.state.doc.resolve(context.linkPosition)) : Selection.fromJSON(current.state.doc, context.selection);
      // An unnecessary selection transaction dismisses the current AI preview.
      if (!current.state.selection.eq(selection)) current.view.dispatch(current.state.tr.setSelection(selection).setMeta('addToHistory', false));
      current.view.focus(); handleCommand(action.command);
    } catch (error) { notify(errorText(error)); }
  }
  function copyFormat() {
    const current = editorRef.current, copied = current && !current.isDestroyed ? captureFormatting(current.state, docStyle) : null;
    if (!copied) { notify('Place the cursor in a paragraph or select text to copy its formatting.'); return; }
    setFormatting(copied); notify('Formatting copied. Select a passage, then choose Paste formatting.');
  }
  function pasteFormat() {
    if (requestRef.current || transition.current) return;
    if (!pasteFormatting(editorRef.current, formatting)) notify('Copy formatting first, then select a passage or place the cursor in a paragraph.');
    else notify('Formatting applied. Use Undo to revert this change.');
  }

  paneActions.current = {
    register: (id, current) => {
      const previous = paneEditors.current.get(id);
      if (current) paneEditors.current.set(id, current); else paneEditors.current.delete(id);
      if (!current && editorRef.current === previous) { editorRef.current = null; setEditor(null); }
    },
    ready: handleEditorReady,
    content: (id, ...args) => { if (id === workspaceRef.current.activeId && args[1] === editorRef.current) onContentChanged(...args); },
    selection: id => { if (id === workspaceRef.current.activeId) onEditorSelection(); },
    action: (id, action) => { if (id === workspaceRef.current.activeId) onEditorAction(action); },
    activate: activatePane, remove: removePane, drag: setDraggingTab,
    textDragStart: (id, current, event) => paneTextDrag.current.start(id, current, event),
    textDragOver: (id, event) => paneTextDrag.current.over(id, paneEditors.current.get(id), event, !transition.current && !namedSave.current && !modal),
    textDragLeave: (id, event) => paneTextDrag.current.leave(paneEditors.current.get(id), event),
    textDragEnd: () => paneTextDrag.current.clear(),
    textDrop: (id, event) => paneTextDrag.current.drop(id, paneEditors.current.get(id), event, activatePane, !transition.current && !namedSave.current && !modal),
    chapter: async (id, chapterId) => { await switchProject(id); if (workspaceRef.current.activeId === id && !transition.current) changeChapter(chapterId); },
    editChapter, reorderChapter, deleteChapter: () => openChapterDelete(chapter.id), canImportImages, notice: notify,
  };

  const walkthroughState = { prefs, project, workspace, editor, activeId, busy, ghost, proposal, aiError, panel, query, path, modal, focus, searchOpen, switching };
  const tour = useWritingWalkthrough(walkthroughState, {
    create: createTutorialDocument, activate: activateTutorialDocument, dismiss, save: saveLocal, updatePrefs, changeChapter,
    canType: (current, projectId) => !transition.current && editorRef.current === current && projectRef.current?.id === projectId,
    closeModal: () => setModal(null), showWorkspace: () => { setFocus(false); setLeftOpen(true); },
    prepareChat: text => { setFocus(false); setPanel('assist'); setInstruction(text); const current = editorRef.current; if (current && !current.isDestroyed) current.commands.setTextSelection(current.state.doc.content.size - 1); requestAnimationFrame(() => document.querySelector('[aria-label="Ask the writing assistant"]')?.focus()); }
  });
  tourRef.current = tour;
  const aiGrammar = useInlineGrammar({ editor, api, prefs, projectId: project?.id, chapterId: chapter?.id, chapters: project?.chapters, language: documentLanguage,
    paused: !!busy || !!modal || switching || savingNamed || tour.isCurrent || !!proposal, onNotice: notify });
  aiGrammarRef.current = aiGrammar;
  useEffect(() => {
    if (modal?.type === 'tutorial' && project && !switching) tour.begin();
  }, [modal?.type, !!project, switching]);

  if (!api) return <div className="boot-screen"><Feather /><h1>WRAITER is a desktop application.</h1><p>Open WRAITER to work with local files.</p></div>;
  if (!project) return <div className="boot-screen"><Feather size={38} /><h1>{bootError ? 'Could not open the workspace' : 'Opening WRAITER…'}</h1>{bootError ? <><p role="alert">{bootError}</p><button className="primary-button" onClick={() => { setBootError(''); setBootAttempt(value => value + 1); }}>Retry</button></> : toast && <p>{toast}</p>}</div>;
  const totalWords = projectWords(project), chapterWords = contentWordCount(chapter.content);
  const selectedWords = editor && !editor.isDestroyed ? wordCount(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ')) : 0;
  const activeReferences = (project.references || []).filter(r => r.enabled !== false);
  const editorCommand = command => {
    if (!editor || editor.isDestroyed) return;
    const refocus = !editor.view.hasFocus();
    if (refocus) editor.view.focus();
    const chain = command(editor.chain());
    if (refocus) chain.scrollIntoView();
    chain.run();
  };
  const backgroundColour = editor?.getAttributes('textStyle').backgroundColor;
  const clearFormatting = () => editorCommand(chain => chain.unsetAllMarks().clearNodes().command(({ tr }) => {
    if (tr.selection.empty) tr.setStoredMarks([]);
    return true;
  }));
  const undoInfo = historyStatus(journal);
  const chatSettings = { ...prefs, ...prefs.taskProfiles?.chat };
  const busyTask = busy === 'background-chat' ? 'chat' : busy;
  const localBusy = busyTask && (prefs.taskProfiles?.[busyTask]?.provider || prefs.provider) === 'local';
  const docStyle = project.documentStyle || { fontFamily: 'Cambria', fontSize: 12, lineHeight: 1.5 };
  const titleStyle = editor?.isActive('heading', { level: 1 }) ? 'heading1' : editor?.isActive('heading', { level: 2 }) ? 'heading2' : editor?.isActive('heading', { level: 3 }) ? 'heading3' : 'paragraph';

  const currentSource = sourceStatus?.tabId === workspace.activeId && sourceStatus.path === path ? sourceStatus : null;
  const fileWarning = currentSource?.state === 'missing' ? 'This file was moved, renamed or deleted. Locate it to load the saved version. Your current draft is safe in recovery.'
    : currentSource?.state === 'changed' ? 'This file changed outside WRAITER. Load the modified version to refresh it. Your current draft will be kept in Open recent.'
    : currentSource?.state === 'unavailable' ? currentSource.message : saveError;
  return <div onDropCapture={captureFileDrop} onDragOverCapture={captureFileHover} onDragLeave={event => { const reference = event.target.closest?.(".reference-panel"); if (reference && !reference.contains(event.relatedTarget)) reference.removeAttribute("data-file-drop"); }} className={`app ${focus ? 'focus-mode' : ''} ${isWeb ? 'web-app' : ''} ${mobileTools ? 'mobile-tools-open' : ''}`} style={{ '--writing-font': docStyle.fontFamily, '--writing-size': `${docStyle.fontSize}pt`, '--writing-leading': docStyle.lineHeight, '--writing-measure': `${prefs.measure}px`, '--document-zoom': (prefs.zoom || 100) / 100 }}>
    {isWeb && <nav className="web-writing-navigation" aria-label="Writing controls"><button className="secondary-button" onClick={() => api.openLibrary?.()}>Library</button><button className="secondary-button" onClick={() => setModal({ type: 'web-menu' })}>Menu</button><button className="secondary-button mobile-nav-only" aria-expanded={leftOpen && !focus} onClick={() => { setFocus(false); setPanel(null); setLeftOpen(value => !value); }}>Chapters</button><button className="secondary-button mobile-nav-only" aria-expanded={mobileTools} onClick={() => setMobileTools(value => !value)}>Format</button><button className="secondary-button mobile-nav-only" onClick={() => { setFocus(false); setLeftOpen(false); setPanel(value => value === 'assist' ? null : 'assist'); }}>Assistant</button>{panel && <button className="secondary-button mobile-nav-only" onClick={() => setPanel(null)}>Close panel</button>}</nav>}
    {!isWeb && <div className="desktop-cloud-navigation"><button className="primary-button" onClick={() => setModal({ type: 'suggest-feature' })}>Suggest</button><button className="secondary-button" onClick={() => setModal({ type: 'cloud-library' })}>Cloud library</button></div>}
    {!focus && <ProjectTabs tabs={workspace.tabs} openingId={openingTab} activeId={workspace.activeId} panes={panes} project={project} path={path} saveState={saveState} request={requestRef.current} cache={tabCache.current} disabled={switching || savingNamed || reorderingTabs || !!modal} onActivate={switchProject} onClose={closeProject} onCycle={cycleProject} onMove={moveProjectTab} onNew={createNew} onDrag={setDraggingTab} />}
    <div className="workspace" id="project-workspace" role="tabpanel" aria-labelledby={`project-tab-${workspace.activeId}`} inert={switching || (modal && modal.type !== 'tutorial') ? true : undefined}>
      {!focus && leftOpen && <aside className="sidebar">
        <div className="project-switcher"><div className="project-avatar"><BookOpen size={21} /></div><div className="project-switcher-text"><small>YOUR MANUSCRIPT</small><button className="project-title-button" onClick={() => setModal({ type: 'rename' })} title="Rename this manuscript.">{project.title}<PenLine size={12} /></button></div></div>
        {isWeb && <button className="secondary-button mobile-nav-only" onClick={() => setLeftOpen(false)}>Close chapters</button>}
        <button className="sidebar-search" onClick={() => searchOpen ? closeSearch() : openSearch()} title={shortcutHint("Find and replace text across the manuscript or current chapter.", prefs.hotkeys?.find)}><Search size={15} />Find in manuscript<kbd>{formatShortcut(prefs.hotkeys?.find)}</kbd></button>
        <div className="sidebar-section-label">MANUSCRIPT <IconButton icon={Plus} title="Add chapter" onClick={addChapter} /></div>
        <ChapterOutline project={project} activeId={chapter.id} renameId={renameId} onRenameStart={setRenameId} onRenameEnd={() => setRenameId(null)} onActivate={id => { changeChapter(id); if (isWeb && window.matchMedia('(max-width: 760px)').matches) setLeftOpen(false); }} onNavigate={navigatePassage} onRename={renameOutlineChapter} onMove={moveChapter} disabled={!!busy || switching || savingNamed} />
        <button className="add-chapter" onClick={addChapter}><Plus size={15} />New chapter</button>
        <button className="add-chapter" onClick={() => setModal({ type: 'templates' })} title="Create a reusable manuscript template or start a new manuscript from one.">Document templates…</button>
        <BookmarksPanel project={project} editor={editor} chapterId={chapter.id} onChange={commitProjectBatch} onNavigate={navigatePassage} disabled={!!busy || switching || savingNamed} onError={notify} />
        <div className="sidebar-divider" />
        <button data-tour="references" className={`sidebar-nav ${panel === 'references' ? 'selected' : ''}`} onClick={() => setPanel(panel === 'references' ? null : 'references')} title="Manage the reference files included with AI requests."><BookMarked size={17} />Reference library<span>{project.references?.length || 0}</span></button>
        <button data-tour="notes" className={`sidebar-nav ${panel === 'notes' ? 'selected' : ''}`} onClick={() => setPanel(panel === 'notes' ? null : 'notes')} title="Keep private notes and choose the writing-voice instructions shared with AI."><PenLine size={17} />Notes & voice</button>
        <button className={`sidebar-nav ${panel === 'comments' ? 'selected' : ''}`} onClick={() => panel === 'comments' ? setPanel(null) : showComments()} title="Read and manage comments attached to passages."><MessageSquare size={17} />Comments<span>{(project.comments || []).filter(item => !item.resolved).length}</span></button>
        <button data-tour="history" className={`sidebar-nav ${panel === 'history' ? 'selected' : ''}`} onClick={() => setPanel(panel === 'history' ? null : 'history')} title="Inspect edits, undo changes, and revisit saved versions."><History size={17} />Revision history<span>{undoInfo.totalEdits}</span></button>
        <div className="sidebar-spacer" />
        {prefs.goal > 0 && <div className="session-progress"><span>Session: {sessionWords.toLocaleString()} / {Number(prefs.goal).toLocaleString()} words</span><div className="progress-track"><div style={{ width: Math.min(100, sessionWords / prefs.goal * 100) + '%' }} /></div></div>}
      </aside>}
      <div className="document-workspace">
        <div className="document-topbar"><div className="document-location"><IconButton icon={leftOpen && !focus ? PanelLeftClose : PanelLeftOpen} title="Toggle manuscript sidebar" onClick={() => { setFocus(false); setLeftOpen(!leftOpen); }} /><button className="document-name" onClick={() => setModal({ type: 'rename' })} title="Rename this manuscript.">{project.title}</button><ChevronRight size={13} /><span>{chapter.title}</span></div><div className="document-actions"><button className={'save-indicator ' + (saveState === 'error' ? 'error' : '')} title={saveError || path || 'Saved in recovery. Use File → Save to choose a file.'} onClick={() => saveNamed()}>{saveState === 'saving' || saveState === 'pending' ? <LoaderCircle size={13} className="spin" /> : saveState === 'error' ? <Info size={13} /> : <Check size={13} />}<span>{saveState === 'error' ? 'Save needs attention' : saveState === 'recovery' ? 'Recovery saved' : saveState === 'saved' ? path ? 'Saved' : 'Autosaved' : 'Saving'}</span></button><IconButton icon={Focus} title="Focus view" active={focus} onClick={() => handleCommand('focus')} hint={shortcutHint(focus ? "Show the toolbars and side panels." : "Hide the toolbars and side panels to focus on writing.", prefs.hotkeys?.focus)} /><div className="side-panel-buttons" role="group" aria-label="Side panels">{SIDE_PANELS.map(({ id, title, icon }) => <IconButton key={id} icon={icon} title={`Toggle ${title.toLowerCase()}`} active={!focus && panel === id} aria-pressed={!focus && panel === id} onClick={() => { if (!focus && panel === id) setPanel(null); else { setFocus(false); if (id === 'comments') showComments(); else if (id === 'review') showReview(); else setPanel(id); } }} />)}</div><div className="side-panel-close"><IconButton icon={PanelRightClose} title="Close side panel" disabled={focus || !panel} onClick={() => setPanel(null)} /></div></div></div>
        <div className="document-panels">
      <main className="main-panel">
        {!focus && <div className="writer-toolbar formatbar" role="toolbar" aria-label="Text formatting">
          <CaseMenu editor={editor} disabled={!!busy || switching || savingNamed} onError={notify} />
          <div className="native-toolbar-group"><IconButton icon={FilePlus2} title="New manuscript" shortcut={prefs.hotkeys?.new ?? DEFAULT_HOTKEYS.new} onClick={createNew} /><IconButton icon={FolderOpen} title="Open manuscript" shortcut={prefs.hotkeys?.open ?? DEFAULT_HOTKEYS.open} onClick={() => openDocument()} /><IconButton icon={Save} title="Save manuscript" shortcut={prefs.hotkeys?.save ?? DEFAULT_HOTKEYS.save} onClick={() => saveNamed()} />{api.reloadProject && api.platform !== 'web' && <IconButton icon={RotateCcw} title="Refresh from disk" disabled={!path || switching || savingNamed} onClick={() => reloadDocument()} hint="Load the saved file, or locate it if it moved. Your current draft is preserved in Open recent." />}<IconButton icon={Undo2} title="Undo" shortcut={editorModifier + '+Z'} disabled={!undoInfo.canUndo} onClick={() => travelHistory('undo')} /><IconButton icon={Redo2} title="Redo" shortcut={macKeyboard ? 'Shift+Meta+Z' : 'Ctrl+Shift+Z'} disabled={!undoInfo.canRedo} onClick={() => travelHistory('redo')} /></div>
          <div className="native-toolbar-group"><select className="paragraph-style-select" aria-label="Paragraph style" value={titleStyle} onChange={e => editorCommand(c => e.target.value === 'paragraph' ? c.setParagraph() : c.setHeading({ level: Number(e.target.value.at(-1)) }))} title="Apply normal text or a heading level to the current or selected paragraphs."><option value="paragraph">Normal</option><option value="heading1">Heading 1</option><option value="heading2">Heading 2</option><option value="heading3">Heading 3</option></select><button className="secondary-button" type="button" onMouseDown={event => event.preventDefault()} onClick={() => setModal({ type: 'named-styles' })} title="Create, edit, and apply reusable paragraph or character styles.">Styles…</button><FontPicker value={editor?.getAttributes('textStyle').fontFamily || docStyle.fontFamily} fonts={fonts} onOpen={loadFonts} onChange={font => editorCommand(c => c.setFontFamily(font))} /><FontSizeInput value={parseFloat(editor?.getAttributes('textStyle').fontSize || docStyle.fontSize)} onApply={size => editorCommand(c => c.setFontSize(size + 'pt'))} /></div>
          <div className="native-toolbar-group"><IconButton icon={Bold} title="Bold" shortcut={editorModifier + '+B'} active={editor?.isActive('bold')} onClick={() => editorCommand(c => c.toggleBold())} /><IconButton icon={Italic} title="Italic" shortcut={editorModifier + '+I'} active={editor?.isActive('italic')} onClick={() => editorCommand(c => c.toggleItalic())} /><IconButton icon={Underline} title="Underline" shortcut={editorModifier + '+U'} active={editor?.isActive('underline')} onClick={() => editorCommand(c => c.toggleUnderline())} /><ColourPicker kind="text" colour={editor?.getAttributes('textStyle').color} onApply={colour => editorCommand(c => c.setColor(colour))} onClear={() => editorCommand(c => c.unsetColor())} /><HighlightPicker active={editor?.isActive('highlight') || !!backgroundColour} colour={editor?.getAttributes('highlight').color || backgroundColour} onApply={colour => editorCommand(c => c.unsetBackgroundColor().setHighlight({ color: colour }))} onClear={() => editorCommand(c => c.unsetHighlight().unsetBackgroundColor())} /><IconButton icon={RemoveFormatting} title="Clear formatting" onMouseDown={e => e.preventDefault()} onClick={clearFormatting} hint="Remove text and paragraph formatting from the selection, or reset formatting at the cursor." /><FormatPainter available={!!editor && !busy && !switching} hasFormatting={!!formatting} onCopy={copyFormat} onPaste={pasteFormat} /><IconButton icon={MessageSquare} title="Add comment" disabled={!editor || editor.state.selection.empty || !!busy || switching} onMouseDown={e => e.preventDefault()} onClick={() => showComments(true)} hint={selectedWords ? "Attach a comment to the selected passage." : "Select a passage first, then add a comment."} /></div>
          <div className="native-toolbar-group"><IconButton icon={AlignLeft} title="Align left" active={editor?.isActive({ textAlign: 'left' })} onClick={() => editorCommand(c => c.setTextAlign('left'))} /><IconButton icon={AlignCenter} title="Align centre" active={editor?.isActive({ textAlign: 'center' })} onClick={() => editorCommand(c => c.setTextAlign('center'))} /><IconButton icon={AlignRight} title="Align right" active={editor?.isActive({ textAlign: 'right' })} onClick={() => editorCommand(c => c.setTextAlign('right'))} /><IconButton icon={List} title="Bullet list" active={editor?.isActive('bulletList')} onClick={() => editorCommand(c => c.toggleBulletList())} /><IconButton icon={ListOrdered} title="Numbered list" active={editor?.isActive('orderedList')} onClick={() => editorCommand(c => c.toggleOrderedList())} /></div>
          <div className="native-toolbar-group"><IconButton icon={Image} title="Insert image" disabled={!editor || !!busy || switching || savingNamed} onMouseDown={event => event.preventDefault()} onClick={() => insertPickedImage(editorRef.current, () => api.image())} /><IconButton icon={Link2} title="Insert or edit link" shortcut={prefs.hotkeys?.insertLink ?? DEFAULT_HOTKEYS.insertLink} onMouseDown={event => event.preventDefault()} onClick={editLink} /><IconButton icon={Table2} title="Table tools" onClick={() => setModal({ type: 'table' })} hint="Insert a table, or edit rows, columns and cells in the current table." /><IconButton icon={SlidersHorizontal} title="Paragraph and document formatting" onClick={() => setModal({ type: 'format' })} hint="Adjust paragraph spacing and indents, or set the manuscript’s default font and spacing." /></div>
        </div>}
        {!focus && <div className="ai-toolbar" role="toolbar" aria-label="Writing assistance"><button className={prefs.enabled ? 'active' : ''} aria-pressed={prefs.enabled} onClick={() => handleCommand('toggle-ai')} title={shortcutHint(prefs.enabled ? "Turn off AI writing assistance." : "Turn on AI writing assistance using your saved connections.", prefs.hotkeys?.toggleAI)}><PenLine size={14} />AI {prefs.enabled ? 'on' : 'off'}</button><button disabled={tour.isCurrent} className={prefs.continuous ? 'active' : ''} aria-pressed={prefs.continuous} onClick={() => handleCommand('toggle-continuous')} title={tour.isCurrent ? "Automatic requests pause in the practice manuscript. Your saved preference is unchanged." : shortcutHint(prefs.continuous ? "Stop requesting suggestions automatically after typing pauses." : "Request suggestions automatically after typing pauses while AI is on.", prefs.hotkeys?.toggleContinuous)}>Automatic suggestions {tour.isCurrent ? 'paused for tour' : prefs.continuous ? 'on' : 'off'}</button><span className="toolbar-divider" /><button disabled={!!busy} onClick={() => handleCommand('complete')} title={shortcutHint(selectedWords ? "Ask AI for alternative wording or a translation of the selected text. Review before accepting." : "Ask AI to suggest what comes next at the cursor. Review before accepting.", prefs.hotkeys?.complete)}>Suggest <kbd>{formatShortcut(prefs.hotkeys?.complete ?? 'Tab')}</kbd></button><button disabled={!!busy || !selectedWords} onClick={() => askAI('correct')} title={shortcutHint(selectedWords ? "Ask AI to correct spelling, grammar and punctuation in the selection. Review before applying." : "Select a passage first to ask AI for spelling, grammar and punctuation corrections.", prefs.hotkeys?.correct)}><CheckCheck size={14} />Correct</button><button disabled={!!busy || !selectedWords} onClick={() => askAI('rewrite')} title={shortcutHint(selectedWords ? "Ask AI for alternative wording, or translate the selection into the document language." : "Select a word or passage first to rephrase it or translate it into the document language.", prefs.hotkeys?.rewrite)}>Rephrase / translate</button><div className="toolbar-spacer" /><button onClick={() => setModal({ type: 'settings', tab: 'connections' })} title="Choose the AI connection and model used for each writing task."><Settings2 size={14} />AI settings</button></div>}
        <AIGrammarHints grammar={aiGrammar} editor={editor} />
        {selectedImage(editor) && <div className="image-selection-tools" role="toolbar" aria-label="Image controls"><span>Drag a corner to resize</span><button className="secondary-button" disabled={!!busy || switching || savingNamed} onMouseDown={event => event.preventDefault()} onClick={showImageProperties} title="Adjust image size, text wrapping and the description used by screen readers.">Image properties…</button></div>}
        {searchOpen && <SearchPanel focusRequest={searchFocus} key={project.id} query={query} onQueryChange={setQuery} replacement={replacement} onReplacementChange={setReplacement} scope={searchScope} onScopeChange={setSearchScope} options={searchOptions} onOptionsChange={setSearchOptions} results={searchResults} activeResult={activeSearchId} onActivate={activateSearchResult} onReplace={(result, value) => replaceSearchResults([result], value)} onReplaceAll={(results, value) => replaceSearchResults(results, value, true)} onClose={closeSearch} busy={!!busy || switching} />}
        {fileWarning && <div className="inline-warning file-warning" role="status"><Info size={16} /><span>{fileWarning}</span>{path && api.reloadProject && api.platform !== 'web' && <><button disabled={switching || savingNamed} title="Load the file from disk. Your current draft will be preserved in Open recent." onClick={() => reloadDocument()}>{currentSource?.state === 'missing' ? 'Try original path' : 'Load modified version'}</button><button disabled={switching || savingNamed} onClick={() => reloadDocument(true)}>Locate file…</button></>}<button disabled={switching || savingNamed} onClick={() => saveNamed(true)} title="Choose a new file for this manuscript when the current file cannot be saved.">Save a copy</button></div>}
        <MultitaskWorkspace panes={panes} activeId={workspace.activeId} draggingId={draggingTab} disabled={switching || savingNamed || reorderingTabs || !!modal}
          onPlace={multitaskProject} onResize={resizePanes} onDragEnd={() => setDraggingTab(null)} renderPane={(id, multiple) => {
            const active = id === workspace.activeId;
            const data = active ? { project, chapterId: chapter.id, epoch, tracking } : paneSnapshots.current.get(id);
            if (!data) return null;
            return <DocumentPane id={id} {...data} active={active} multiple={multiple} prefs={prefs} actions={paneActions}>{active ? <>
            {ghost && <div className="ghost-controls"><span>{ghost.kind === 'revision' ? 'Selected text · proposed replacement' : 'Suggested continuation'}</span><button onClick={() => acceptGhost()} title={shortcutHint(ghost.kind === "revision" ? "Replace the selected text with this suggestion." : "Insert this suggestion at the cursor.", prefs.hotkeys?.accept)}><kbd>{formatShortcut(prefs.hotkeys?.accept ?? 'Tab')}</kbd> Accept</button><button onClick={retryAI} title="Discard this preview and ask AI for a different suggestion."><RotateCcw size={13} />Another</button><button onClick={rejectSuggestion} title={shortcutHint("Discard this suggestion and keep your wording.", prefs.hotkeys?.dismiss)}><kbd>{formatShortcut(prefs.hotkeys?.dismiss ?? 'Escape')}</kbd> Dismiss</button></div>}
            {busy && !['chat', 'background-chat'].includes(busy) && <div className="generation-inline" role="status">{localBusy && localProgress ? localProgress.message : 'Generating suggestion…'}<button onClick={dismiss} title="Cancel the current AI request.">Cancel</button></div>}
            {!!continuationNotices.length && <div className="continuation-notice" role="status"><Info size={16} /><div>{continuationNotices.map(message => <p key={message}>{message}</p>)}</div><button aria-label="Dismiss continuation notice" onClick={() => setContinuationNotices([])}>Dismiss</button></div>}
            </> : null}</DocumentPane>;
          }} />
        <div className="writer-status writing-status"><div><span className="file-format-label">{binding?.format?.toUpperCase() || 'WRAITER'}</span><span>{selectedWords ? selectedWords + ' selected' : chapterWords.toLocaleString() + ' words'}</span><span className="status-dot">·</span><span>{totalWords.toLocaleString()} in document</span>{(tracking || trackedChanges.length > 0) && <button className={`review-status ${tracking ? 'recording' : ''}`} onClick={() => showReview()} title={tracking ? 'Text edits are being recorded. Open review to stop recording or accept/reject edits.' : 'Open pending edits to accept or reject them.'}>{tracking ? 'Recording edits · ' : ''}{trackedChanges.length} to review</button>}</div><div><select className="layout-select" aria-label="Document layout" value={project.layout || 'story'} onChange={event => { const chosen = LAYOUTS[event.target.value]; updateProject({ layout: event.target.value, showStatistics: chosen.showStatistics, documentStyle: { ...docStyle, fontFamily: chosen.fontFamily, fontSize: chosen.fontSize, lineHeight: chosen.lineHeight } }, 'Apply ' + chosen.name + ' layout'); }} title="Apply a layout preset, including its default font, spacing and statistics display.">{Object.entries(LAYOUTS).map(([id, value]) => <option key={id} value={id}>{value.name}</option>)}</select><select className="language-select" aria-label="Content language" value={documentLanguage} onChange={e => updateProject({ language: e.target.value })} title="Set this manuscript’s language for spelling checks and AI translation.">{[...new Map([...LANGUAGES, [documentLanguage, languageName(documentLanguage)]]).entries()].map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select><button data-tour="page-view" onClick={() => handleCommand('page-view')} title={prefs.pageMode === "pages" ? "Switch to a continuous writing view." : "Show page divisions in the writing view."}>{prefs.pageMode === 'pages' ? 'Divided pages' : 'Continuous view'}</button><select aria-label="Document zoom" value={prefs.zoom || 100} onChange={e => setDocumentZoom(e.target.value)} title="Change the writing-view magnification; exported text size stays the same.">{!ZOOM_LEVELS.includes(prefs.zoom) && <option value={prefs.zoom}>{prefs.zoom}%</option>}{ZOOM_LEVELS.map(zoom => <option key={zoom} value={zoom}>{zoom}%</option>)}</select></div></div>
      </main>
      {!focus && panel && <aside className="inspector">
        <div className="inspector-heading"><div className="inspector-title">{SIDE_PANELS.filter(item => item.id === panel).map(({ id, title, icon: Icon }) => <React.Fragment key={id}><Icon size={17} /><span>{title}</span></React.Fragment>)}</div></div>
        {panel === 'assist' && <><div className="chat-session-bar"><select aria-label="Previous chats" value={project.activeChatId || ''} disabled={Boolean(busy && busy !== 'background-chat')} onChange={event => selectChat(event.target.value)} title="Switch between conversations saved with this manuscript.">{!chatSessions.length && <option value="">No previous chats</option>}{chatSessions.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}</select><IconButton icon={Plus} title="New chat" disabled={Boolean(busy && busy !== 'background-chat')} onClick={startNewChat} hint="Start a separate conversation for this manuscript; previous chats stay saved." /></div><div className="inspector-body" ref={chatScrollRef}>
          <div className="assist-actions"><button onClick={() => askAI('continue')} disabled={!!busy}><span className="assist-action-icon"><PenLine size={17} /></span><span><strong>Continue writing</strong><small>A suggestion at your cursor</small></span><kbd>Tab</kbd></button><button onClick={() => askAI('correct')} disabled={!!busy} title={shortcutHint(selectedWords ? "Ask AI to correct spelling, grammar and punctuation in the selection. Review before applying." : "Select a passage first to ask AI for spelling, grammar and punctuation corrections.", prefs.hotkeys?.correct)}><span className="assist-action-icon"><CheckCheck size={18} /></span><span><strong>Check this passage</strong><small>Spelling, grammar & punctuation</small></span><ChevronRight size={14} /></button><button onClick={() => askAI('rewrite')} disabled={!!busy} title={shortcutHint(selectedWords ? "Ask AI for alternative wording, or translate the selection into the document language." : "Select a word or passage first to rephrase it or translate it into the document language.", prefs.hotkeys?.rewrite)}><span className="assist-action-icon"><WandSparkles size={17} /></span><span><strong>Find another phrasing</strong><small>A fresh take on selected text</small></span><ChevronRight size={14} /></button></div>
          <div className="context-summary"><div><BookOpen size={14} /><strong>Writing context</strong></div><p>{selectedWords ? `Chat edits are limited to ${selectedWords} selected words.` : 'Chat can work across all chapters.'} Inline suggestions use text near your cursor.{activeReferences.length ? ` ${activeReferences.length} reference${activeReferences.length > 1 ? 's' : ''} enabled.` : ''}</p><button onClick={() => setPanel('references')} title="Choose which attached reference files the AI can use.">Manage references <ArrowUpRight size={12} /></button></div>
          {!prefs.enabled && <div className="connect-card"><span className="section-eyebrow">AI CONNECTION</span><p>{isWeb ? 'Connect your own cloud AI provider.' : 'Connect a local model or your preferred AI provider.'}</p><button className="primary-button" onClick={() => setModal({ type: 'settings', tab: 'connections' })} title="Choose the AI connection and model used for each writing task.">AI connections <ArrowUpRight size={14} /></button><small>{isWeb ? 'Your provider bills your own API account. Local recovery protects drafts during connection loss.' : 'Writing and saving always work offline.'}</small></div>}
          {prefs.enabled && <div className="provider-badge"><span className="tiny-dot" /><span>{providerNames[chatSettings.provider]}<small>{chatSettings.model || 'Default model'}</small></span><IconButton icon={Settings2} title="Connection settings" onClick={() => setModal({ type: 'settings', tab: 'connections' })} /></div>}
          {aiError && <div className="ai-error" role="alert"><Info size={16} /><p>{aiError}</p><button onClick={() => setAiError('')}>Dismiss</button></div>}
          {proposal && proposal.text !== proposal.original && <div className="revision-card"><div className="revision-heading"><Sparkles size={14} /><strong>Suggested revision</strong></div><small>ORIGINAL</small><p className="original-text">{proposal.original}</p><small>PROPOSED</small><p className="proposed-text">{proposal.text}</p>{proposal.changesStructure && <p className="small-muted">This changes paragraph structure or embedded content. Formatting inside the selection may be simplified; surrounding text stays intact.</p>}<div className="revision-actions"><button className="primary-button" onClick={acceptProposal} title="Replace the selected passage with this proposed revision."><Check size={14} />Accept</button><IconButton icon={RotateCcw} title="Another phrasing" onClick={retryAI} hint="Discard this preview and ask AI for a different revision." /><IconButton icon={X} title="Reject revision" onClick={rejectSuggestion} hint="Discard the proposed revision and keep your wording." /></div></div>}
          <div className="chat-log" role="log" aria-live="polite" aria-relevant="additions">
            {!messages.length && <div className="chat-empty"><MessageSquare size={22} /><p>Start a new conversation about this project.</p><small>Chats are saved with the project and stay separate from manuscript exports.</small></div>}
            {agentActivity.length > 0 && <div className="agent-activity" aria-label="Assistant actions">{agentActivity.map((step, index) => <div className={'agent-step ' + step.state} key={step.id || index}><span>{step.label || step.tool}</span>{step.count != null && <small>{step.count}</small>}</div>)}</div>}
            {messages.map(message => {
              const entry = journal?.entries.find(item => item.id === message.historyEntryId), editState = entry ? assistantEditState(journal, entry.id) : null;
              const changeSummary = assistantChangeSummary(entry, project);
              return <div className={'chat-message ' + message.role} key={message.id}><span>{message.role === 'user' ? 'YOU' : 'ASSISTANT'}</span><p>{message.text}</p>{message.pending && <small className="chat-message-note">Edits are ready and will be applied when this project is active.</small>}{message.warning && <small className="chat-message-warning">{message.warning}</small>}{message.edits > 0 && <div className="assistant-edit-result"><small>{editState === 'reverted' ? 'Reverted' : editState === 'undone' ? 'Undone' : 'Applied · one undo step'}</small>{changeSummary.length > 0 && <ul className="assistant-change-summary">{changeSummary.slice(0, 4).map((text, i) => <li key={i}>{text}</li>)}{changeSummary.length > 4 && <li>{changeSummary.length - 4} more changes in the report</li>}</ul>}<div className="assistant-report-actions"><button className="secondary-button" disabled={!entry} onClick={() => setModal({ type: 'assistant-changes', entryId: message.historyEntryId })} title="Inspect the text, formatting and chapter changes made by this assistant response.">Review changes</button><button className="secondary-button" disabled={journal?.activeIds[journal.cursor - 1] !== message.historyEntryId} onClick={() => travelHistory('undo')} title="Undo this assistant response’s changes together. Available when it is the latest edit.">Undo assistant edit</button></div></div>}</div>;
            })}
            {busy && busy !== 'continue' && <div className="thinking"><LoaderCircle size={15} className="spin" />{localBusy && localProgress ? localProgress.message : busy === 'chat' ? 'Thinking it through…' : busy === 'background-chat' ? `Finishing a request in “${requestRef.current?.projectTitle || 'another project'}”…` : 'Reading your selection…'}<button onClick={dismiss} title="Cancel the current AI request.">Cancel</button></div>}
          </div>
        </div><div className="chat-composer"><textarea aria-label="Ask the writing assistant" placeholder="Ask a question or request an edit to your document…" value={instruction} onChange={e => setInstruction(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy && instruction.trim()) askAI('chat'); } }} /><div><span>{prefs.enabled ? providerNames[chatSettings.provider] : 'Choose a connection'}</span><button aria-label="Send writing question" disabled={!!busy || !instruction.trim()} onClick={() => askAI('chat')} title="Send your message to the writing assistant (Enter). Requested document edits are applied and can be undone."><ArrowUp size={16} /></button></div><small><kbd>Enter</kbd> send · <kbd>Shift+Enter</kbd> new line. The assistant can inspect and edit your document; edits stay undoable.</small></div></>}
        {panel === 'references' && <div className="inspector-body reference-panel"><div className="panel-description"><h3>Reference files</h3><p>Add character sheets, research, or canon. Enabled references accompany AI requests; originals stay separate.</p></div><button className="primary-button full" onClick={async () => { try { const items = await api.reference(); if (!items.length) return; attachReferences(items); } catch (e) { notify(errorText(e)); } }} title="Attach Markdown or plain-text files as context for AI requests."><Plus size={15} />Add reference files</button><p className="small-muted">Drop Markdown or text files here · refreshes saved edits<br />Inline suggestions use up to 48,000 characters. Chat can read enabled references in sections.</p>{!(project.references || []).length && <div className="empty-state"><BookMarked size={32} /><p>No reference files attached.</p><small>Attach Markdown or text files to include them in AI context.</small></div>}{(project.references || []).map(reference => <div className="reference-card" key={reference.id}><div><BookMarked size={16} /><strong>{reference.name}</strong><IconButton icon={Trash2} title={`Remove ${reference.name}`} onClick={() => updateProject({ references: project.references.filter(r => r.id !== reference.id) })} hint="Detach this reference from the manuscript; the original file stays on disk." /></div><p>{reference.text.slice(0, 130)}{reference.text.length > 130 ? '…' : ''}</p><label className="check-label"><input type="checkbox" checked={reference.enabled !== false} onChange={e => updateProject({ references: project.references.map(r => r.id === reference.id ? { ...r, enabled: e.target.checked } : r) })} title="Include this reference’s text when asking AI for help." />Include in AI context</label><button className="text-button" onClick={() => setModal({ type: 'reference', reference })} title="Read the reference text attached to this manuscript.">Read reference <ArrowUpRight size={12} /></button></div>)}</div>}
        {panel === 'notes' && <div className="inspector-body notes-panel"><div className="panel-description"><h3>Notes</h3><p>Private notes and instructions for this manuscript.</p></div><label className="field-label">PRIVATE NOTES <small>Not sent to AI</small></label><textarea className="notes-textarea" aria-label="Private manuscript notes" placeholder="A scene to come back to. A question to leave open…" value={project.notes || ''} onChange={e => updateProject({ notes: e.target.value })} /><label className="field-label">YOUR WRITING VOICE <small>Included in AI context</small></label><textarea className="notes-textarea voice" aria-label="Writing voice instructions" placeholder="For example: British spelling. Keep dialogue informal. Preserve deliberate fragments. Never rename characters." value={project.style || ''} onChange={e => updateProject({ style: e.target.value })} /><p className="small-muted">These are your instructions. AI suggestions never update them automatically.</p></div>}
        {panel === 'review' && <TrackedReview changes={trackedChanges} chapterId={activeId} tracking={tracking} selectedId={activeRevision} issue={trackingIssue} onToggle={toggleTracking} disabled={!!busy || switching || savingNamed} onReview={reviewEdits} onNavigate={change => { setActiveRevision(change.id); navigatePassage(change.chapterId, { from: change.from, to: change.to }, { focusEditor: false }); }} />}
        {panel === 'comments' && <CommentsPanel key={project.id} project={project} editor={editor} selection={editor && !editor.isDestroyed ? { chapterId: activeId, from: editor.state.selection.from, to: editor.state.selection.to } : null} onChange={commitProjectBatch} onNavigate={navigateComment} disabled={!!busy || switching} activeCommentId={activeCommentId} focusRequest={commentFocus} />}
        {panel === 'history' && <><HistoryPanel tab={historyTab} onTabChange={setHistoryTab} journal={journal} gitHistory={gitHistory} onUndo={() => travelHistory('undo')} onRedo={() => travelHistory('redo')} onCheckpoint={() => createSnapshot()} onRestoreGit={item => setModal({ type: 'git-restore', item })} onPreviewGit={previewGitVersion} onCheckpointSettings={() => setModal({ type: 'settings', tab: 'connections', task: 'checkpoint' })} onOpenTree={() => setModal({ type: 'version-tree' })} />{Boolean(project.snapshots?.length) && <details className="legacy-snapshots"><summary>Earlier embedded snapshots</summary>{project.snapshots.map(item => <button className="secondary-button" key={item.id} onClick={() => setModal({ type: 'restore', item })} title="Review the option to restore this earlier embedded snapshot.">{item.name}</button>)}</details>}</>}
      </aside>}
        </div>
      </div>
    </div>
    {toast && <div className="toast" role="status"><CheckCircle2 size={16} /><span>{toast}</span><IconButton icon={X} title="Dismiss notification" onClick={() => setToast('')} /></div>}
    {proposal?.alternatives && editor && <RephraseOptions editor={editor} proposal={proposal} onChoose={chooseOption} onAccept={index => { chooseOption(index); acceptProposal(); }} onDismiss={rejectSuggestion} onRetry={retryAI} onRefine={retryAI} />}
    {modal?.type === 'privacy' && <Privacy Modal={Modal} onClose={() => setModal(null)} />}
    {modal?.type === 'report-ai' && <ReportAI Modal={Modal} onClose={() => setModal(null)} />}
    {modal?.type === 'setup' && <SetupWizard prefs={prefs} updatePrefs={updatePrefs} Modal={Modal} onClose={() => setModal(null)} onTutorial={() => setModal({ type: 'tutorial' })} />}
    <WritingWalkthrough tour={tour} state={walkthroughState} onSetup={() => setModal({ type: 'setup' })} onEnable={() => updatePrefs({ enabled: true })} onExport={openExport} />
    {modal?.type === 'proofread' && <ProofreadingDialog Modal={Modal} project={project} activeChapterId={activeId} editor={editor} schema={schema} prefs={prefs} updatePrefs={updatePrefs} onApply={applyProofreadSuggestions} onClose={() => setModal(null)} onConnectionSettings={() => setModal({ type: 'settings', tab: 'connections', task: 'proofread' })} />}
    {modal?.type === 'statistics' && <StatisticsDialog Modal={Modal} project={project} onClose={() => setModal(null)} />}
    {modal?.type === 'tab-stops' && <TabStops Modal={Modal} target={modal.target} onClose={() => setModal(null)} />}
    {modal?.type === 'local-grammar' && <LocalGrammarDialog Modal={Modal} editor={editor} language={documentLanguage} initialHintId={modal.hintId} onClose={() => setModal(null)} />}
    {modal?.type === 'personal-dictionary' && <PersonalDictionary Modal={Modal} language={documentLanguage} onClose={() => setModal(null)} />}
    {modal?.type === 'page-setup' && <PageSetupDialog Modal={Modal} project={project} onClose={() => setModal(null)} onApply={printLayout => { updateProject({ printLayout }, 'Page setup'); setModal(null); }} />}
    {modal?.type === 'named-styles' && <NamedStyles Modal={Modal} styles={project.namedStyles || []} onClose={() => setModal(null)} onSave={style => { const current = projectRef.current; const list = current.namedStyles || []; updateProject({ namedStyles: list.some(item => item.id === style.id) ? list.map(item => item.id === style.id ? style : item) : [...list, style] }, `Save style ${style.name}`); }} onClear={() => { clearNamedStyles(editorRef.current); setModal(null); }} onApply={style => { if (!style || !applyNamedStyle(editorRef.current, style)) { notify('Select text or place the cursor in a paragraph to apply the style.'); return; } setModal(null); }} />}
    {modal?.type === 'suggest-feature' && <SuggestionDialog Modal={Modal} submit={api.submitSuggestion} signIn={api.cloudLogin} onClose={() => setModal(null)} onSent={() => { setModal(null); notify('Suggestion submitted.'); }}/>}
    {modal?.type === 'thesaurus' && <Thesaurus Modal={Modal} api={api} initial={modal.word} language={documentLanguage} onClose={() => setModal(null)} />}
    {modal?.type === 'go-paragraph' && <Modal title="Go to paragraph" subtitle={chapter?.title || 'Current chapter'} onClose={() => setModal(null)}><GoToParagraph doc={editor?.state.doc} position={editor?.state.selection.head} onGo={goToParagraph} onCancel={() => setModal(null)} /></Modal>}
    {isWeb && <MobileWritingBar editor={editor} hidden={!!modal} ghost={ghost} busy={!!busy} onSuggest={() => handleCommand('complete')} onAccept={acceptGhost} onDismiss={rejectSuggestion} onUndo={() => travelHistory('undo')} onRedo={() => travelHistory('redo')} canUndo={undoInfo.canUndo} canRedo={undoInfo.canRedo} fontSize={parseFloat(editor?.getAttributes('textStyle').fontSize || docStyle.fontSize)} onFontSize={size => editorCommand(chain => chain.setFontSize(size + 'pt'))} />}
    {modal?.type === 'cloud-library' && <CloudLibrary Modal={Modal} project={project} onClose={() => setModal(null)} onUpload={async asNew => { await saveLocal(); return api.cloudUpload(projectRef.current, asNew); }} onOpen={async id => { let opened = false; await projectTransition(async () => { const result = await api.cloudOpen(id); await installWorkspace(result); opened = true; setModal(null); }); if (!opened) throw new Error('The cloud document could not be opened. Your current draft is preserved.'); }} />}
    {ContextMenu && <ContextMenu actions={actionRef} editor={editorRef} hotkeys={prefs.hotkeys} notify={notify} />}
    {modal?.type === 'web-menu' && <WritingMenu Modal={Modal} web={isWeb} hotkeys={prefs.hotkeys} onClose={() => setModal(null)} onCommand={handleCommand} />}
    {modal?.type === 'change-case' && <Modal title="Change case" onClose={() => setModal(null)}>
      {editor?.state.selection.empty ? <p>Select the text to change, then open Change case.</p> :
        <CaseMenu editor={editor} onApplied={() => setModal(null)} onError={notify} />}
    </Modal>}
    {modal?.type === 'settings' && <Settings Modal={Modal} initialTab={modal.tab} initialTask={modal.task} prefs={prefs} updatePrefs={updatePrefs} commandRef={settingsCommand} onClose={() => setModal(modal.fromMap ? { type: 'version-tree' } : null)} notify={notify} />}
    {modal?.type === 'templates' && <TemplatesDialog Modal={Modal} project={project} onCreate={createFromTemplate} onClose={() => setModal(null)} />}
    {modal?.type === 'rename' && <Modal title="Document title" onClose={() => setModal(null)}><form onSubmit={e => { e.preventDefault(); setModal(null); }}><label className="field-label">TITLE</label><input className="field-input" aria-label="Manuscript title" value={project.title} onChange={e => updateProject({ title: e.target.value })} /><div className="modal-footer"><button className="primary-button">Done</button></div></form></Modal>}
    {modal?.type === 'export' && <ExportDialog Modal={Modal} project={project} chapterId={activeId} hasSelection={Boolean(modal.selectionDoc)} onExport={exportDocument} onClose={() => setModal(null)} initialPreview={modal.print} />}
    {modal?.type === 'image-properties' && <ImageProperties Modal={Modal} image={modal.image} onClose={() => setModal(null)} onApply={attrs => { if (requestRef.current || transition.current || namedSave.current || editorRef.current !== modal.image.editor || !applyImageProperties(modal.image, attrs)) return false; setModal(null); return true; }} />}
    {modal?.type === 'document-notes' && <DocumentNotes Modal={Modal} editor={editor} chapterTitle={chapter.title} onClose={() => setModal(null)} onInsert={kind => showNote(kind)} onEdit={pos => showNote(null, pos)} />}
    {modal?.type === 'note' && <NoteDialog Modal={Modal} target={modal.target} onDelete={() => { if (tracking || requestRef.current || transition.current || namedSave.current || editorRef.current !== modal.target.editor || !removeNote(modal.target)) return false; setModal(null); return true; }} onClose={() => setModal(null)} onApply={attrs => { if (requestRef.current || transition.current || namedSave.current || editorRef.current !== modal.target.editor || !applyNote(modal.target, attrs)) return false; setModal(null); return true; }} />}
    {modal?.type === 'link' && <Modal title="Link to something" onClose={() => setModal(null)}><form onSubmit={event => { event.preventDefault(); applyLink(String(new FormData(event.currentTarget).get('href') || '').trim()); }}><input className="field-input" name="href" aria-label="Link address" placeholder="https://" defaultValue={modal.value} maxLength={8000} /><div className="modal-footer"><button type="button" className="secondary-button" onClick={() => applyLink('', true)} title="Remove the link while keeping its text.">Remove link</button><button className="primary-button" title="Apply this address to the selected text or current link.">Apply link</button></div></form></Modal>}
    {modal?.type === 'table' && <TableTools Modal={Modal} editor={editor} onClose={() => setModal(null)} />}
    {modal?.type === 'format' && <Modal title="Paragraph and document formatting" onClose={() => setModal(null)} wide><div className="settings-section"><h3>Selected paragraphs</h3><div className="form-grid"><label>Line spacing<select className="field-input" defaultValue={editor?.getAttributes('paragraph').lineHeight || docStyle.lineHeight} onChange={e => editorCommand(c => c.setParagraphFormat({ lineHeight: Number(e.target.value) }))}>{[1, 1.15, 1.5, 2, 2.5, 3].map(n => <option key={n}>{n}</option>)}</select></label><label>Space before (pt)<input className="field-input" type="number" min="0" max="72" defaultValue={editor?.getAttributes('paragraph').spaceBefore ?? 0} onChange={e => editorCommand(c => c.setParagraphFormat({ spaceBefore: Math.max(0, Math.min(72, Number(e.target.value))) }))} /></label><label>Left indent (pt)<input className="field-input" type="number" min="-144" max="144" defaultValue={editor?.getAttributes('paragraph').leftIndent ?? 0} onChange={e => editorCommand(c => c.setParagraphFormat({ leftIndent: Math.max(-144, Math.min(144, Number(e.target.value))) }))} /></label><label>Right indent (pt)<input className="field-input" type="number" min="-144" max="144" defaultValue={editor?.getAttributes('paragraph').rightIndent ?? 0} onChange={e => editorCommand(c => c.setParagraphFormat({ rightIndent: Math.max(-144, Math.min(144, Number(e.target.value))) }))} /></label><label>Space after (pt)<input className="field-input" type="number" min="0" max="72" defaultValue={editor?.getAttributes('paragraph').spaceAfter ?? 8} onChange={e => editorCommand(c => c.setParagraphFormat({ spaceAfter: Math.max(0, Math.min(72, Number(e.target.value))) }))} /></label><label>First-line indent (pt; negative for hanging)<input className="field-input" type="number" min="-144" max="144" defaultValue={editor?.getAttributes('paragraph').firstLineIndent || 0} onChange={e => editorCommand(c => c.setParagraphFormat({ firstLineIndent: Math.max(-144, Math.min(144, Number(e.target.value))) }))} /></label></div><div className="button-grid"><button className="secondary-button" onClick={() => editorCommand(c => c.setTextAlign('justify'))} title="Align the selected paragraphs with both the left and right margins.">Justify</button><button className="secondary-button" onClick={() => editorCommand(c => c.toggleBlockquote())} title="Format the current or selected paragraphs as a quotation.">Block quote</button><button className="secondary-button" onClick={() => editorCommand(c => c.setHorizontalRule())} title="Insert a horizontal divider at the cursor.">Scene break</button><button className="secondary-button" onClick={() => editorCommand(c => c.toggleStrike())} title="Draw a line through the selected text.">Strikethrough</button><button className="secondary-button" aria-pressed={!!editor?.isActive('superscript')} onClick={() => editorCommand(c => c.toggleMark('superscript'))} title="Raise the selected text above the normal text line.">Superscript</button><button className="secondary-button" aria-pressed={!!editor?.isActive('subscript')} onClick={() => editorCommand(c => c.toggleMark('subscript'))} title="Lower the selected text below the normal text line.">Subscript</button><button className="secondary-button" onClick={clearFormatting} title="Remove text and paragraph formatting from the selection, or reset formatting at the cursor.">Clear formatting</button></div></div><div className="settings-section"><h3>Document defaults</h3><p className="small-muted">Applies to text without explicit formatting and to exports.</p><label className="check-label"><input type="checkbox" aria-label="Show reading statistics below chapter title" checked={project.showStatistics ?? documentLayout(project).showStatistics} onChange={event => updateProject({ showStatistics: event.target.checked }, 'Show reading statistics')} />Show word count and reading time below chapter titles</label><div className="form-grid"><label>Default font<FontPicker label="Default document font" value={docStyle.fontFamily} fonts={fonts} onOpen={loadFonts} onChange={font => updateProject({ documentStyle: { ...docStyle, fontFamily: font } })} /></label><label>Default size (pt)<input className="field-input" type="number" min="6" max="96" aria-label="Default document size" value={docStyle.fontSize} onChange={e => { const size = Number(e.target.value); if (size >= 6 && size <= 96) updateProject({ documentStyle: { ...docStyle, fontSize: size } }); }} /></label><label>Default line spacing<select className="field-input" value={docStyle.lineHeight} onChange={e => updateProject({ documentStyle: { ...docStyle, lineHeight: Number(e.target.value) } })}>{[1, 1.15, 1.5, 2, 2.5, 3].map(n => <option key={n}>{n}</option>)}</select></label></div></div><div className="modal-footer"><button className="primary-button" onClick={() => setModal(null)}>Done</button></div></Modal>}
    {modal?.type === 'snapshot' && <Modal title="Save version" onClose={() => setModal(null)}><form onSubmit={e => { e.preventDefault(); createSnapshot(new FormData(e.currentTarget).get('label')); }}><label className="field-label">Version description</label><input className="field-input" name="label" aria-label="Version description" placeholder="e.g. Before revising the opening" maxLength="200" /><div className="modal-footer"><button className="primary-button" title="Save a named checkpoint of the manuscript to revisit later.">Save version</button></div></form></Modal>}
    {modal?.type === 'version-tree' && <Modal title="History map" onClose={() => setModal(null)} className="story-map-dialog"><CheckpointGraph key={project.id} viewState={historyMapView} aiEnabled={prefs.enabled} onSettings={() => setModal({ type: 'settings', tab: 'connections', task: 'checkpoint', fromMap: true })} history={gitHistory} projectId={project.id} journal={journal} onMerge={api.prepareGitMerge ? item => setModal({ type: 'branch-merge', item, target: projectRef.current, tabId: workspaceRef.current.activeId }) : undefined} onPreview={item => previewGitVersion(item, true)} onRestore={item => setModal({ type: 'git-restore', item, fromMap: true })} /></Modal>}
    {modal?.type === 'branch-merge' && <BranchMergeDialog Modal={Modal} tabId={modal.tabId} aiEnabled={prefs.enabled} target={modal.target} item={modal.item} destination={gitHistory.entries.find(item => item.revision === gitHistory.headRevision)?.displayTitle || gitHistory.entries.find(item => item.revision === gitHistory.headRevision)?.title} prepare={() => prepareBranchMerge(modal.target, modal.tabId, modal.item.revision)} onApply={(context, candidate) => applyBranchMerge(modal, context, candidate)} onClose={() => setModal({ type: 'version-tree' })}/>}
    {modal?.type === 'git-preview' && <Modal title={modal.item.displayTitle || modal.item.title || modal.item.message} subtitle={new Date(modal.item.date).toLocaleString()} onClose={() => setModal(modal.fromMap ? { type: 'version-tree' } : null)} wide><p className="small-muted">{modal.item.summary || 'Saved manuscript version'}{modal.item.location ? ` · ${modal.item.location}` : ''}</p><label className="field-label">Chapter<select className="field-input" aria-label="Preview chapter" value={modal.chapterId} onChange={event => setModal({ ...modal, chapterId: event.target.value })}>{modal.version.chapters.map(chapter => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></label><CheckpointPreview chapter={modal.version.chapters.find(chapter => chapter.id === modal.chapterId) || modal.version.chapters[0]} passage={modal.item.passage}/><div className="modal-footer"><button className="secondary-button" onClick={() => setModal(modal.fromMap ? { type: 'version-tree' } : null)}>{modal.fromMap ? 'Back to map' : 'Close preview'}</button><button className="primary-button" onClick={() => setModal({ type: 'git-restore', item: modal.item, chapterId: modal.chapterId, fromMap: modal.fromMap })} title="Review restoring this saved version and continuing from it.">Continue from this version</button></div></Modal>}
    {modal?.type === 'git-restore' && <Modal title="Continue from this version?" subtitle={(modal.item.displayTitle || modal.item.title || modal.item.message) + ' · ' + new Date(modal.item.date).toLocaleString()} onClose={() => setModal(modal.fromMap ? { type: 'version-tree' } : null)}><p className="notice-copy">Your current document will be saved as a checkpoint. Both drafts will be available in the history map.</p><div className="modal-footer"><button className="secondary-button" onClick={() => setModal(modal.fromMap ? { type: 'version-tree' } : null)}>Cancel</button><button className="primary-button" onClick={() => restoreGitVersion(modal.item.revision)} title="Save a checkpoint of the current draft, then restore this version and continue from it.">Continue here</button></div></Modal>}
    {modal?.type === 'recent' && <Modal title="Recent manuscripts" onClose={() => setModal(null)}><div className="recent-list">{recents.length ? recents.map(target => <button className="secondary-button" key={target} title={target} onClick={() => { setModal(null); openDocument(target); }}>{target.split(/[\\/]/).pop()}</button>) : <p>No saved manuscripts yet.</p>}</div></Modal>}
    {modal?.type === 'delete-chapter' && <Modal title={'Delete “' + modal.title + '”?'} subtitle="A snapshot of your manuscript will be kept before the chapter is removed." onClose={() => setModal(null)}><div className="modal-footer"><button className="secondary-button" onClick={() => setModal(null)}>Keep chapter</button><button className="danger-button" onClick={confirmChapterDelete}>Delete chapter</button></div></Modal>}
    {modal?.type === 'restore' && <Modal title="Return to this revision?" subtitle="We’ll capture your current version first, so you can return to it later." onClose={() => setModal(null)}><div className="modal-footer"><button className="secondary-button" onClick={() => setModal(null)}>Keep writing</button><button className="primary-button" onClick={() => { const item = modal.item; dismiss(); updateProject({ title: item.title, chapters: structuredClone(item.chapters), notes: item.notes || '', style: item.style || '', language: item.language || project.language, documentStyle: item.documentStyle || project.documentStyle, printLayout: structuredClone(item.printLayout), namedStyles: structuredClone(item.namedStyles || []), references: structuredClone(item.references || []), comments: structuredClone(item.comments || []), bookmarks: structuredClone(item.bookmarks || []), snapshots: [snapshot(project, 'Before restoring a revision'), ...project.snapshots].slice(0, 20) }); setActiveId(item.chapters[0].id); setEpoch(x => x + 1); setModal(null); notify('Revision restored.'); }} title="Replace the current manuscript with this embedded snapshot. This can be undone.">Restore revision</button></div></Modal>}
    {modal?.type === 'reference' && <Modal title={modal.reference.name} subtitle="Attached copy. Linked files refresh separately before each AI request." onClose={() => setModal(null)} wide><pre className="reference-reader">{modal.reference.text}</pre></Modal>}
    {modal?.type === 'notice' && <Modal title={modal.title} onClose={() => setModal(null)}><p className="notice-copy">{modal.text}</p><div className="modal-footer"><button className="primary-button" onClick={() => setModal(null)}>Continue writing</button></div></Modal>}
    {modal?.type === 'assistant-changes' && <Modal title="Assistant changes" onClose={() => setModal(null)} wide><AssistantChanges entry={journal.entries.find(entry => entry.id === modal.entryId)} project={project} state={assistantEditState(journal, modal.entryId)} onRevert={() => revertAssistantEdit(journal.entries.find(entry => entry.id === modal.entryId))} /></Modal>}
    {modal?.type === 'about' && <Modal title={`WRAITER · ${appVersion}`} subtitle="Desktop writing with integrated AI assistance." onClose={() => setModal(null)}><p className="notice-copy">Keep multiple projects in tabs, reopen recent files from the File menu, and choose whether to restore all tabs or start a clean project. Every project retains its own editing history and saved assistant conversations. Chat requests can finish in their originating project while you work elsewhere.</p><p className="notice-copy">Choose a writing layout and export the full manuscript, a chapter or selected text to office formats, PDF, EPUB, BBCode and more. Office documents with unsupported features need a compatibility review before overwriting; the complete original is preserved.</p><p className="small-muted">Exact live print-layout editing and direct Grok Build connections remain future work. Office import/export supports the documented text and formatting features; complex layouts may require review.</p></Modal>}
  </div>;
}
