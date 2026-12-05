# WRAITER user guide

## Cloud beta

Open [wraiter.lecani.se](https://wraiter.lecani.se), create an email account and confirm the email. Account passwords require at least 10 characters with letters and numbers. Capitals and symbols are optional.

Sign in with your WRAITER email and password or choose an available Google, Facebook or GitHub button. The desktop app opens your browser and returns you to the Cloud library. A new account may ask for an email address and a WRAITER confirmation code.

If you already use WRAITER, sign in the usual way first. Open **Sign-in methods** in web account options or the desktop Cloud library and choose **Connect** for each provider you want to use. If prompted, confirm your current sign-in first. The same connections work across both web hostnames and the desktop app wherever that provider is enabled.

Private encryption is selected by default. On a personal device, choose **Trust this device and get recovery key** and save the key. WRAITER remembers document access after sign-in. On a new device you can enter the recovery key or select **Approve from another device**. Choose **Use a document passphrase** if you prefer to type a separate secret. On another device, sign in and enter the document passphrase or recovery key. Select **Remember document access on this device** on a personal device to reopen your library after signing in. Signing out forgets that device's saved key.

To use your cloud library without a document passphrase, select **Use unencrypted storage…** during setup, or **Document access → Turn off cloud encryption…** in an unlocked library. Read the notice and select **Store my cloud documents unencrypted**. This changes every cloud document on both WRAITER sites. A fresh device can open the library after signing in. Your local desktop manuscripts are uploaded only when you choose to upload them.

To encrypt the library again, select **Document access → Turn on cloud encryption**, choose a new document passphrase and save the recovery key. Older unencrypted backups may still exist. If the connection drops during conversion, reopen the library to check its current setting. An unsuccessful conversion preserves the original documents.

Existing users can sign in as usual and open **Document access → Upgrade document protection** in web account options or the desktop Cloud library. Open the existing library first, using its earlier password, passphrase or saved recovery key if prompted. Update your other clients before upgrading. An unlocked device can set a new document passphrase. Account password resets restore sign-in. Keep your recovery key somewhere accessible if your devices are lost.

If you forget the document passphrase, sign in on the new device and select **Approve from another device**. Keep the one-time code on screen. On a device that can still open the same library, open **Document access → Approve a device** in web account options or the desktop Cloud library. Scan or choose a photo of the QR code, or enter the full code directly. Select **Approve device**. Once your new device opens the library, use **Set a new document passphrase** if needed. Codes expire in five minutes and should only be entered on your own unlocked device.

Open **Document storage** at sign-in setup or in the library. Choose **Connect Google Drive** to create a WRAITER folder in your Drive, or **Connect GitHub repository** to choose a private repository. If the repository list is empty, choose **Choose repositories on GitHub**, grant WRAITER access, then refresh the list. You can connect storage regardless of which account you use to sign in.

Your choice sets the destination for new manuscripts on desktop and web. Each existing manuscript shows its location. Use **Move to** on its row to transfer it and its editing history to the selected destination. A change of default alone moves no files. A new WRAITER session may ask you to reconnect the provider. Local desktop manuscripts are uploaded only when you choose **Upload**.

The library supports creating, importing, renaming, downloading and deleting documents with 250 MB included on the WRAITER server. Files in your own Drive or repository use that provider’s space. Existing over-limit hosted libraries can still open, download, shrink, move or delete manuscripts. **Download library** creates one decrypted ZIP with `.wraiter` files and separate editing histories. Extract it and open the documents in WRAITER desktop. Keep downloaded files private. On desktop, **Cloud library** signs in to the same account and lets you explicitly upload or open a separate local copy. Cloud transfers do not continuously synchronize your desktop files.

In the web editor, open **Settings → Connections** and supply your own supported cloud provider API key. Requests go directly to that provider and use its billing. The browser does not use desktop Codex helpers or run local generative models. Provider API keys stay in memory and clear when you reload or sign out. A remembered device can reopen your documents after a reload.

On a phone, **Menu** holds the main commands, and the writing bar above the keyboard provides AI suggestion/accept, bold, italic, font size and undo/redo controls. **Chapters**, **Assistant** and **Format** open the corresponding panels. Widening the window restores the desktop panels you had open.

## Desktop controls

Detailed desktop controls and behaviour, including the existing version 0.20.3 features. For the download and a short introduction, start with the [README](../README.md). If you get stuck, see [troubleshooting](TROUBLESHOOTING.md).

The icon buttons at the top right of the manuscript open **Writing assistant**, **Reference library**, **Notes & voice**, **Comments**, **Review edits**, and **Revision history**. Hover over an icon for its name. The active button is highlighted; click it again to close the panel. The navigation bar stays above the sidebar, keeping the icons in place as panels open or switch. A separate close button at the far right hides the sidebar. These controls also work with the manuscript sidebar hidden and leave Focus view when opening a panel.

## Local activity and error logs

**Settings → Logging** controls automatic log cleanup and includes **Open log folder**. Logs are stored in the application's user profile, normally `%APPDATA%\WRAITER\Logs`; the folder button opens the actual location for your installation or development profile.

WRAITER records app startup and exit, settings changes, panels and dialogs opening or closing, window activity, explicit document/provider operations and their duration, and diagnostic errors. Operations have IDs so overlapping work can be followed separately. It also records renderer/child-process crashes and detects a previous session that ended without a normal exit, linking that warning to the previous session ID. An interrupted session can result from a force-close, power loss or crash; it does not identify the cause by itself.

Typing, cursor movement, scrolling, successful autosaves and background polling are excluded. Logs and automatic JSON crash reports contain no manuscript text, chats, document titles or paths, credentials, provider responses, or free-text setting values. Settings entries name the changed fields and include before/after values for switches, numbers and fixed choices. Errors retain their type, category, known system code, application source locations and available underlying causes; raw error messages are omitted because they can contain private text. Packaged builds retain source maps so a developer can trace renderer locations back to their source. Nothing is uploaded automatically.

Detected crashes, hangs and serious runtime failures also produce a separate `wraiter-crash-…json` report in `Logs`, with the session ID, app/runtime versions, memory statistics, pending operations and recent diagnostic events. Use **Open log folder** to find the report and the matching session’s `.jsonl` files when reporting a problem. These reports give a developer the surrounding evidence; a sudden power loss, native main-process crash or forced termination may prevent a final JSON report from being written.

**Automatically delete old logs** is on by default. **Keep logs for (months)** accepts 1–24 calendar months, with a default of **1**. Apply or save the settings to use the new policy. Cleanup runs at startup, hourly while WRAITER is open, and after applying a cleanup change. It deletes WRAITER log files and JSON crash reports whose last write is older than the selected period. Turning cleanup off keeps these files until you turn it back on. Cleanup only touches WRAITER's diagnostic files in `Logs`; recovery files, editing history and native crash dumps are separate.

Logs use UTF-8 JSON Lines (`.jsonl`), one timestamped event per line with a session ID. Files rotate daily and at approximately 2 MiB, and repeated identical errors are limited to avoid flooding the folder. The small `session.json` file tracks whether the latest session exited normally.

**Save native crash dumps** is an optional, separate setting, off by default. Enable it when investigating a crash inside Electron, native code or a graphics driver, then apply the setting and restart WRAITER. Disabling it also takes effect after restart. Unlike filtered logs and JSON reports, these binary memory dumps can contain manuscript text, credentials and other private data from memory. Dumps stay on this computer; WRAITER never uploads them automatically. Use **Open crash dump folder** to find them under the application profile’s `CrashDumps` directory. Log cleanup does not remove them; review and delete them separately when they are no longer needed, and consider their contents before sharing them.

## Projects and startup

**File → Open recent** lists the last 12 opened or saved documents, including preserved unnamed drafts. Selecting a file that is already open activates its tab. Clear recent list removes the list entries without deleting files.

With the Windows file association enabled, double-click a `.wraiter` file in Explorer or choose **Open with → WRAITER**. The file opens in the existing WRAITER window, or starts WRAITER if it is closed. Current typing is saved before switching projects, and files that are already open reuse their tabs. Requests received during setup or another dialog wait until that dialog closes.

**New**, **Open**, and the **+** beside the tabs add a project in the same window. Each tab has independent chapters, formatting, notes, file format, recovery, chat sessions and editing history. Assistant chats are saved with their project; use the chat dropdown to reopen an earlier conversation or **New chat** to begin another. Chat requests keep running against their originating project when you change chapter or project; its tab shows working and reply-ready indicators, and completed replies are saved there while completed edits are applied when you return. Inline completions still cancel on a project switch so they cannot appear in another document. Save As and Export cannot overwrite another tab's open file.

Use **Ctrl+Tab** / **Ctrl+Shift+Tab** to cycle projects, and **Ctrl+W** or a tab's **×** to close it. Middle-click a tab to close it, or right-click for Close tab, Close other tabs, Close tabs to the right, and Move left/right. Drag tabs to reorder them; a marker shows the drop edge and the order survives restart. On a focused tab, Ctrl+Shift+Left/Right also moves it. These shortcuts can be changed in Settings. Closing an unnamed draft preserves it in Open Recent; named files remain on disk. Closing the last tab leaves a blank project.

The tab right-click menu also includes **Save**, **Save As…**, **Export…**, **Print Preview…**, and **Revision History**. These activate the clicked project before opening its existing document controls. Save As lets you choose a new filename, location or supported format; cancelling leaves the file unchanged. These actions are available for unnamed drafts too.

**Open in Explorer** selects the clicked document in its folder. **Copy File Path** and **Copy File Name** (including the extension) copy its location details without changing the active project. These three actions are disabled for unnamed drafts until you save them to a file.

**Settings → General → When WRAITER starts** offers:

- **Restore all open project tabs** (default): restores the tab order, last active project, chapter and reading position, including unnamed drafts. Each project's atomic undo history remains available.
- **Open a clean new project**: starts with one blank tab. Named documents remain saved, and unnamed drafts or unreviewed native edits are preserved in Open Recent.

WRAITER remembers the window size and position, whether it was maximized, which sidebars were open, the selected Revision history view, and Focus view. **Restore all open project tabs** also restores the visible Multitask panels in order, with their relative widths and reading positions. These choices stay in the local profile when you update WRAITER. Starting with a clean project keeps the window and sidebar choices and opens one document panel.

Each tab has a separate recovery file in application data. Restoring projects does not require Git. A copied WRAITER document opened alongside its original receives an independent project identity so its future undo history cannot mix with the original's.

## Side-by-side multitasking

Right-click another document's tab and choose **Multitask → Open to the left** or **Open to the right**. This places it beside the active document. Repeat to add more documents in a row. You can also drag a tab onto either half of a document panel: the preview shows the resulting arrangement, with the destination highlighted at its final width. Moving a visible document keeps its panel width; adding another document splits the target panel. Press **Escape** to cancel. Drag a visible document's tab or panel title to move its existing panel.

The focused tab has a bright blue line along its top edge. Other tabs open in Multitask have the same line in a pale, greyed blue, so you can see which documents are visible together.

Drag a divider to change the two neighbouring panels' widths. Double-click it to balance that pair. A focused divider also supports **Left/Right**, **Shift+Left/Right** for larger steps, **Home/End** for the minimum/maximum, and **Enter** to balance. Panels keep a readable minimum width; use the horizontal scrollbar when more documents fit than the window can show.

The mouse wheel scrolls only the panel under the pointer, even while you are editing another document. Visible documents stay loaded, including their editing histories, so switching focus does not wait for a save or reload. Only the focused panel has an editing cursor. The first click in another document places its cursor; dragging from that first press selects text. You can immediately copy the selection, click a position in another panel, and paste there. Shift-click extends that document's existing selection. The shared formatting toolbar, chapter outline, Find, Save and undo/redo follow the active document. The selected sidebar stays open and shows that document's revision history, AI conversations, comments, references, notes or tracked edits. Closing the sidebar keeps it closed when you switch documents. Each panel retains its editor, selection, typography and scroll position when focus changes. Its chapter dropdown lets you choose another chapter. Saves keep their original document and file format while you work elsewhere. Inactive documents do not rerender for each keystroke in the active document, and page divisions are recalculated after divider dragging settles.

Drag selected text into another panel to copy it, keeping its formatting. A blue insertion line shows where it will land. The destination becomes active when you drop; undo there removes the copy without changing the source. Dragging text within the same document moves it. Press **Escape** before dropping to cancel.

The **×** in a panel heading, or **Multitask → Remove from multitask**, removes that panel while keeping its tab open. The remaining panels expand to fill the available workspace while preserving their relative widths. Closing a tab still closes its document. Clicking a tab that is already visible focuses its panel; selecting a hidden tab replaces the active panel while leaving the others in place.

## Writing and formatting

- Chapter outline, titles, ordering, status, and word counts; optional comments, notes, references, history, and assistant panels.
- A searchable installed-font picker renders every font name in its own font. Direct controls cover point sizes, text colour, bold/italic/underline, highlighting, clear formatting, alignment, lists, images, links, and tables.
- Paragraph spacing and first-line indentation; document default font/size/line spacing. Document formatting is saved and carried into supported exports.
- Light, Dark, and High contrast themes, document zoom, continuous/divided-page views, and focus mode.
- Whole-manuscript or current-chapter find/replace, undo/redo, local spellchecking, and a content-language selector on the status bar.
- Automatic recovery, preceding-save `.bak` backups, and Git versions. External edits are detected before overwriting a named document.

Choose **Story**, **Article**, **Submission manuscript**, **Report**, or **Notes** from the status bar. Story is the default and hides reading statistics beneath the chapter title. Article shows them. Layouts set document typography and spacing; the paragraph settings dialog also provides an independent reading-statistics checkbox. Word counts remain available in the outline and status bar.

Use the paragraph settings button at the right of the formatting toolbar for document defaults. A toolbar font change affects selected text or newly typed text, like a conventional word processor. Zoom changes only the view.

**Styles…** creates and edits named paragraph and character styles. Save a style, select a passage or place the caret in a paragraph, and choose **Apply saved style**. Editing that definition changes all linked passages; direct formatting on a passage can override the style. Use **Clear named styles** to remove those links from the current selection. Styles travel with WRAITER files and templates; supported properties and links also round-trip through WRAITER-generated Word and OpenDocument files. Some properties of imported Office styles may be simplified and should be reviewed. Saving a style definition is an undoable project action.

**Tools → Paragraph layout…** sets left, right and first-line indents in centimetres, paragraph spacing in points, line spacing and regular tab spacing. The preview illustrates how those settings affect a paragraph. Settings apply to the paragraph at the cursor or the selected paragraphs. Only fields you change are applied, so other formatting stays intact; **Reset to style defaults** clears direct paragraph layout overrides. Apply is one undo step.

**Tools → Insert tab character** inserts a tab without taking over the existing Tab shortcut for AI. Tab spacing repeats evenly across the paragraph. Stops persist in WRAITER, DOCX, ODT and HTML. Imported uneven stops are kept unless you change Tab spacing; they use a regular-interval approximation in the editor/PDF. Non-left aligned stops and leaders from other applications are not retained.

For keyboard font selection, focus the font control and press **Down arrow** to open its search. Type part of the font name, use **Up/Down** to choose, then press **Enter**. **Escape** closes the list and returns to the control; **Tab** continues through the surrounding form. The list opens above low controls when that gives it more room.

**Text colour** and **Highlight colour** offer eight default swatches plus **Custom colour**. Each picker remembers its 12 most recent custom colours, newest first; default and locked colours stay out of history. Click the open padlock beneath a recent swatch to move it into **Locked colours**, below the divider under the defaults. Click its closed padlock to return it to history. Locking only organises the palette; click the swatch itself to apply the colour. Each picker's history and locked colours are saved separately and remain available across documents and app restarts. **Automatic text colour** restores the normal text colour, and **No highlight** removes highlighting while preserving other formatting.

PDF, HTML, EPUB, formatted-text clipboard, Word and OpenDocument exports give highlights the editor’s 26% opacity, blended against the output page. Highlighted text automatically uses whichever of black or white has stronger contrast against that blended colour, including imported text backgrounds. A white page produces lighter highlights than a dark page. Text outside highlights keeps its chosen colour. Regular document saves retain the original highlight and text colours so exporting never changes the editable manuscript.

**Images:** drag PNG, JPEG, GIF or WebP files from File Explorer onto the manuscript page, paste a copied image or screenshot, or choose **Insert image** in the formatting toolbar. Drops insert at the pointer; clipboard images and the file picker use the cursor or replace selected text. Multiple images keep their file order and insert together as one undo step. Each image is embedded in the document, so moving its original file does not break the picture. The page shows a dashed outline during a file drag and reports progress or unreadable/unsupported files. The limit is 10 MB per image and 32 million pixels.

You can continue typing while an image loads; its insertion point follows those edits. Switching chapter/project or undoing before loading finishes cancels that import. Dragging an image already in the manuscript moves it through the editor's normal drag behavior. Images linked in pasted or dropped formatted text become labelled placeholders with guidance to copy the image itself or save and drop its file. Drop WRAITER, ODT, DOCX, Markdown, HTML or text documents anywhere in the window to open project tabs. Mixed drops report unsupported files by name; image files in a mixed page drop insert before the documents open. Existing file compatibility checks still apply.

Select an image to show its corner handles and **Image properties…**. Corner dragging keeps its proportions and commits one undo step. Image properties lets you edit the description and pixel dimensions, with **Keep proportions** enabled by default. Description and size apply together and survive WRAITER, ODT and DOCX save/reopen.

Right-click a chapter in the outline to **Rename**, **Duplicate**, or **Delete** it. A duplicate appears below the original with the same content, formatting and status. Comments and bookmarks stay with the original. Deleting asks for confirmation and keeps a manuscript snapshot. A manuscript must keep at least one chapter.

To rename in place, click the chapter name, pause briefly, then click it again. You can also focus the chapter and press **F2**. **Enter** saves the name; **Escape** cancels. Drag chapters to reorder them using the insertion marker, or use the Move earlier/later buttons. Each of these chapter edits can be undone.

**Ctrl+G** or **Edit → Go to paragraph…** jumps to a numbered paragraph in the current chapter. Enter its number, check the passage preview, then press **Enter**. Numbers match paragraph numbering in the page margin, including headings and paragraphs inside lists, quotes and tables. Navigation preserves your text and undo history. If Ctrl+G was already assigned to another action, that assignment is preserved; Go to paragraph remains available from Edit and can receive its own shortcut in Settings.

**Ctrl+K** or the link toolbar button creates a link for selected text or edits the current link. **Ctrl+click** opens HTTP, HTTPS and mailto links in the default application. Ordinary clicking keeps editing; right-click provides Open, Edit and Remove link.

The status percentage, **View → Zoom document in/out / Actual document size**, **Ctrl+=**, **Ctrl+-**, **Ctrl+0**, and **Ctrl+mouse wheel** over the writing page share document zoom. The interface keeps its size and your reading position is retained.

Select text and use **Clear formatting** beside the highlighter to remove its inline styling and reset its paragraphs to Normal. Undo restores the formatting. Open the arrow beside **Highlight** to choose one of eight colours or a custom colour; the main button applies the last chosen colour or clears an active highlight. **No highlight** removes only the highlight or imported text background, preserving other formatting. These controls also set the formatting for newly typed text when no text is selected.

In the editor, highlight and imported text background colours use 26% opacity over the current page, keeping the text fully opaque and readable in Light, Dark and High contrast. Saved documents retain their original colours; publication and office exports keep those colours without the editor's theme treatment. **Ctrl+Shift+H** toggles highlighting with the same readable appearance.

Use **Copy formatting** and **Paste formatting** beside Clear formatting to reuse a passage's appearance. Copy takes the formatting at the start of the selection, or at the cursor when nothing is selected. It includes supported font, size, text/background colours, emphasis, paragraph alignment, spacing and Heading/Normal style. For a selection with mixed styling, the first character determines the copied formatting.

Paste changes selected characters and their paragraphs' formatting while preserving the target words. With only a cursor, it formats the whole current paragraph. Links, comments, list/table structure and manual page breaks stay with the target; they are never copied from the source. A heading style leaves a list item's required paragraph structure intact. Each paste is one undo step. The copied formatting remains available for repeated use across chapters and project tabs during the current app session; it does not replace the system clipboard.

**Settings → Appearance → Document view** chooses Continuous (the default infinite page) or Divided pages. Both provide almost one viewport of workspace below the document, so the last line can sit higher on screen. The status-bar view button and View menu also switch modes; the choice survives restart. Divided pages use A4 proportions at the current column width and flow wrapped paragraphs automatically. Page gaps and numbers are view decorations, so switching views does not add text, paragraph breaks or undo actions. Oversized tables/objects stay intact on an expanded sheet. Export pagination follows its selected paper preset and can differ from the editing view.

**View → Text numbering** has independent checkboxes for **Row numbers**, **Page numbers**, and **Paragraph numbers**. Small, muted numbers appear in the grey margin outside the paper, and the choices survive restart. Rows count visible wrapped lines; paragraphs count text blocks, including headings and list/table paragraphs. Numbering starts at 1 in each chapter. Page numbers follow the editor's page layout; Continuous view marks the corresponding virtual page starts. Numbers follow edits, zoom and resizing, and are excluded from document text, exports and undo history.

**Ctrl+Enter** inserts a manual page break at the cursor, also available under **Insert → Page break**. It splits the current paragraph and starts the following paragraph on a new page. Backspace at that paragraph's start removes the break. Manual breaks remain visible as markers in Continuous view and persist through save, restart, undo/redo, ODT, DOCX, HTML and PDF. Plain text and Markdown disclose the formatting loss before native save. Page-break insertion has a customizable shortcut; an existing Ctrl+Enter binding is preserved during upgrade instead of being reassigned.

Chapter entries with headings offer a **Headings** disclosure in the outline. Choose a heading to jump to it, including in another chapter. Under **Bookmarks**, select text in the manuscript, enter a name and choose **Add bookmark**. A bookmark follows its passage as you edit; if the passage is removed, the bookmark stays listed as detached. Bookmarks are private project data like passage comments: `.wraiter` files carry them, and Office/text files keep them in local companion state. They are excluded from publication exports and AI context.

Choose **Document templates…** in the manuscript sidebar to save the current chapter text, images and document formatting as a reusable local template. A template starts a separate project with new identifiers. It excludes private notes, references, comments, bookmarks, chats and editing history. Templates are stored in the app's local profile; they are not a backup, and large templates can exceed local storage capacity.

Select text and choose **Change case** in the formatting toolbar for uppercase, lowercase, title case or sentence case. Title case capitalizes each word; sentence case capitalizes the first letter of each paragraph and after `.`, `!` or `?`. The change is one undoable action and keeps existing formatting and private passage anchors.

### Table tools

Open **Table tools** from the formatting toolbar. In a table, click a cell in the preview or drag across several cells. Shift-click and Shift+arrow keys also extend the selection. The four plus buttons insert rows and columns along the corresponding edge of the selection. Use **Merge** to join selected cells or **Split** to divide a merged cell.

![Table tools with cells B2 through C2 selected](images/table-tools.png)

Choose **New table** to pick a size on the grid or enter exact row and column counts. Set **Header row** as needed, then choose **Insert table**.

## Page setup and manuscript notes

**File → Page setup…** sets the manuscript's A4, A5 or Letter paper size, orientation, margins, header and footer. These settings are saved in WRAITER documents, templates and revision snapshots, and are undoable. Standard PDF, DOCX and ODT exports use them. Enter `{page}` or `{pages}` in a header or footer for automatic page numbers. The export dialog starts with the manuscript's setup and can override it for that export. **File → Print preview…** or **Ctrl+P** opens the generated local PDF for preview and printing; the divided-page editing surface remains an approximate writing view.

**Add generated contents list** in PDF, DOCX and ODT export creates a fresh list from the exported chapters and headings. It follows the selected export scope and leaves the manuscript unchanged. This version exports a text list without page numbers or a live Office contents field.

Supported Office page sizes, margins and plain running text are imported, including page-number fields. Complex page sections, different first/odd/even headers, custom paper sizes and rich header/footer formatting may be simplified to a single setup; keep the original file when those features matter.

Use **Insert → Footnotes and endnotes → Insert footnote…** or **Insert endnote…** to add a numbered note at the cursor or after selected prose. Selecting prose does not replace its words. Click an existing numbered marker to read, edit or delete its note; you can also select its marker and press Enter. **Manage document notes…** lists the notes in the current chapter. The dialog explains where notes appear in exports and focuses the note text for writing. A changed manuscript invalidates an open dialog rather than applying a stale location. Inserting, editing and deleting notes support undo/redo. Notes are public manuscript content and travel with supported exports; they are distinct from private passage comments.

Note bodies currently use plain text. DOCX and ODT exports contain real note references and bodies; rich imported note formatting is simplified. The editor numbers footnotes with Arabic numerals and endnotes with Roman numerals within each chapter. PDF/EPUB notes are collected into a note list rather than positioned at each page bottom.

## Right-click actions

Right-click inside a selected passage to keep that selection and open its editing menu. A right-click elsewhere places the cursor at the clicked position. **Shift+F10** opens the same menu for the keyboard selection.

Right-click a broken-wave underline and choose the **AI spelling** or **AI grammar** correction to apply it. Choose **Explain suggestion…** to read the reason or ignore it. **Remove** means the underlined text will be deleted. Longer edits open in full for review. If the dictionary also has spelling suggestions, they appear first. **Ctrl+Z** undoes a correction.

Alongside Undo, Redo and normal clipboard commands, the menu offers **Copy formatting**, **Paste formatting**, **Clear formatting** and **Add comment…**. Copy formatting uses its own reusable buffer; ordinary Copy and Paste continue to use the system clipboard. Formatting paste preserves the target words, links and comment anchors, and is one undo step.

Place the cursor where a chapter should divide and choose **Divide to new chapter here**. Everything from that point onward moves to a new chapter immediately after the current one, which opens ready for writing. A cursor anywhere in a formatted heading, in the empty paragraphs beside it, or at the adjacent paragraph boundary uses that heading as the new chapter title. The heading is removed from the body unless it has an attached comment. Without a nearby heading, the split uses the exact cursor position and a default chapter title you can rename. Formatting and passage comments move with the text. The action needs an empty cursor and content to divide; **Ctrl+Z** undoes the whole split, and Redo restores it.

With AI enabled, selected text offers **Rephrase / translate selection** and **Correct spelling and grammar**. An empty cursor offers **Continue writing here**. These actions use the models chosen for their tasks in Settings and show a preview before changing the manuscript. **Accept suggestion** and **Dismiss suggestion** appear while a preview is available; **Stop generating** appears during a request. **Enable AI** and **AI settings…** are available in the same menu.

**Ask assistant about selection…** opens and focuses the writing assistant, keeping the passage selected. Type your question or editing instruction, then send it. Opening the composer does not send an AI request. Other text fields, including private notes and comment bodies, retain their ordinary native text-editing menus.

Drop `.txt` or `.md` files directly into the **Reference library** panel to attach them as enabled references. A dashed target confirms the drop area; the result reports each accepted or rejected file. References use the existing 20-file limit.

## Search and replace

Open **Edit → Find** / **Edit → Replace**, press **Ctrl+F** / **Ctrl+H**, or use **Find in manuscript** in the chapter sidebar. Ctrl+F seeds the selected phrase and always focuses/selects the query, including when Find is already visible. **Search in → Whole manuscript** is the default; choose **Current chapter** to restrict the results. Searches match literal text, with optional **Match case** and **Whole words**. They search editable chapter text, including lists and tables, and omit private notes and comments.

**Enter** / **Shift+Enter** moves forward/backward while keeping focus in Find, including across chapters. **F3** / **Shift+F3** repeats the last search from the editor; **Escape** closes Find and returns focus to the passage.

Results show surrounding wording and are grouped by chapter. Click a result to select its passage, or use **Previous match** / **Next match**. The selected match is revealed in the manuscript and has a distinct highlight, including results beyond the normal highlight limit. Large lists have **More results** / **Previous results** controls, with the full match count retained.

Enter the replacement and choose **Replace** to change the current match. **Preview replace all** shows the original and replacement for every match in the chosen scope. Review it, then choose **Replace all** to apply the batch. An empty replacement deletes the matched wording. All replacements in that batch, even across chapters, share one persistent undo step. Formatting outside the replaced wording stays intact; replacement text takes the formatting at the start of the match and retains any attached comments. If the manuscript changes after preview, WRAITER refuses the stale batch and asks for a fresh preview. Escape cancels a preview, then closes search.

## Passage comments

Select a passage, then choose **Add comment** on the formatting toolbar or open **Comments** in the sidebar. Write the revision note and choose **Add comment**. Click a saved comment's quoted passage to jump back to its current location. Anchors follow the text as you insert, remove or format surrounding words, and a passage can have more than one comment.

Use **Edit**, **Resolve**, **Reopen** or **Delete** on a comment. The filter offers **Open comments**, **Resolved comments** and **All comments**. If its complete passage is deleted, the note remains saved with **Passage removed · comment retained** instead of jumping to unrelated text. Undoing the deletion restores its anchor. Adding, editing, resolving and deleting comments is undoable.

New comments are private project data: `.wraiter` saves include their text, state and passage anchors. For an open Office or text file, WRAITER keeps these private notes in local companion state. Comments are excluded from exports and AI context by default. Word and OpenDocument exports offer an explicit **Include passage comments** checkbox; this shares attached comments with the recipient, including resolved comments. Detached comments are omitted and comments spanning differently formatted text may be split into separate Office comments. DOCX and ODT comments with text ranges are imported with anchors and author names, and remain in a file of that format when saved. Resolution states are not imported. Ordinary copying and pasting does not create duplicate comment anchors.

## Track text changes

Choose **Tools → Track changes → Record text edits** to start recording. The menu checkmark and status-bar indicator show when recording is on. Recording starts off when opening or switching documents. Added text keeps its normal colour with an accent underline; removed text stays visible with a strike-through until reviewed. Click either to open its review card. **Stop recording** lets you write normally and keeps pending edits for review; it does not accept or reject them.

**Tools → Track changes → Review recorded edits…** opens a side panel alongside the manuscript. Each card shows the original and proposed wording. **Accept change** keeps the proposal; **Reject change** restores the original. A newly recorded replacement is one decision covering both the removal and addition. Choose **Current chapter** or **Whole document** to set the scope; accepting or rejecting all edits requires confirming the number shown and is one undo step. **Show in text** selects the passage. Ordinary undo/redo remain available for individual decisions as well.

Changes persist in `.wraiter` files. Exports show the accepted reading unless **Include tracked text changes** is selected for a Word or OpenDocument export. Directly saved `.docx` and `.odt` files also carry pending text changes; resolve them or save a `.wraiter`/`.docx`/`.odt` copy before saving back to other formats. Office programs can represent replacements as separate insertion and deletion records when reopened.

The tracking mode handles typing, deletion, and plain-text paste within a single paragraph. Structural changes, formatting, multi-paragraph edits, and input-method composition are blocked while tracking is enabled; switch it off to perform those actions. Insertions and deletions in supported Word and OpenDocument files import as reviewable changes. Tracked formatting, moves, or document structure cannot be imported safely and must first be accepted or rejected in the originating application. Comments are separate from tracked changes.

## Proofreading and statistics

Open **Tools → Spelling and grammar → Proofread** for a non-destructive review of selected text, the current chapter, or the whole manuscript. Proofreading has its own provider/model assignment under **Settings → Connections → Proofreading review**; the dialog also lists the models available through that connection. A long scope is divided into bounded passages and the progress indicator shows each batch. The selected text, document language, and writing-voice instructions are sent to that model. Private notes are excluded.

Findings are split into **Definite error**, **Likely problem**, and **Editorial choice**, then grouped by spelling, grammar, punctuation, wrong-word typo, wrong-word meaning, agreement/tense, phrasing, consistency, or capitalization. Each compact item uses a two-line diff: surrounding sentence text is muted, the source phrase is red, and the replacement is green. It also shows the chapter, paragraph, and a short reason. Edit any proposed replacement directly before applying it. Apply one finding, select several, select everything currently shown, or use the clearly labelled **Select all definite**, **Select all likely**, and **Select all editorial** buttons within a category. Each applied batch is one persistent undo step; unaccepted findings never enter the manuscript. WRAITER checks the exact source range before applying, preserves surrounding inline formatting, and refuses stale or overlapping replacements instead of guessing.

AI proofreading is editorial assistance, not an authority: models can miss errors or object to deliberate prose. The severity names describe the model's classification, not a guarantee. **Stop** cancels the active batch and leaves any findings already returned available for review.

**Tools → Word count and statistics** shows manuscript words, characters with and without spaces, chapters, paragraphs, sentences, estimated pages, reading/read-aloud time, vocabulary figures, average lengths, quoted-dialogue share, longest/shortest chapters, and a per-chapter table. Page count is explicitly an estimate; change the words-per-page assumption in the dialog. It is independent of export pagination.

**Tools → Spelling and grammar → Highlight spelling mistakes** controls spelling underlines without sending text to AI. WRAITER bundles dictionaries for English, Danish, Dutch, French, German, Hindi, Italian, Korean, Norwegian Bokmål, Polish, Portuguese, Russian, Spanish, Swedish, and Ukrainian. For other languages, spelling depends on support and dictionaries already available to Windows or Chromium on your computer; WRAITER does not automatically download them. **Language and dictionaries** opens the language settings; the current document language remains selectable in the status bar. The AI proofreading review and local spelling underline are independent.

## Guided setup and first steps

The Microsoft Store edition is installed and updated by Windows. Its **Get Codex / Get Claude Code** buttons open the provider's official setup guide; install the helper using that guide, then return to check your account. The Store edition uses the same writing workspace and tutorial. **Set up later** and **End tour** let you write, save and export with AI off. Cloud assistance and version checkpoints have separate optional dependencies, described below.

Run the WRAITER Setup executable. Choose **Simple** (recommended) or **Advanced**, then an installation folder. **Associate .wraiter files with WRAITER** is checked on a fresh installation; leave it checked to enable double-click opening and Windows' Open with menu. Your choice is remembered on upgrades. WRAITER installs for your Windows account, adds shortcuts and offers to open the app. Installation continues with account setup on first launch; the mode selected in the installer is carried into that guide. The portable app uses the same first-run guide.

1. Choose **Codex** or **Claude Code**.
2. **Check my account** looks for the installed helper and its saved sign-in. If missing, **Install** downloads and runs the provider's official Windows installer. No command typing is needed. Installation needs internet access and can be cancelled; an interrupted provider install may need a retry.
3. **Sign in** opens the provider's authentication flow. Claude Code uses a one-time interactive sign-in window; follow its browser prompts, return to WRAITER, and check the account again. WRAITER does not ask for your account password.
4. **Run writing test** sends a fixed short sample, using a small amount of provider allowance. It sends no manuscript. Setup cannot proceed to its ready screen without a successful response.
5. **Save and start tutorial** assigns the chosen connection to all five writing tasks and enables AI. Simple setup requests suggestions only when asked. Advanced setup exposes a custom helper executable, model selection and automatic suggestions.

An eligible provider account and its usage allowance are separate from WRAITER. **Set up later** lets you write without completing a new connection. Reopen setup from **Help → Set up AI**. Existing installations keep their saved connections and receive the tutorial without repeating setup.

Before enabling cloud AI, review the setup screen's explanation of manuscript passages, enabled references and writing-voice instructions sent to the provider. **Help → Privacy and AI data** contains the full [privacy policy](PRIVACY.md). **Help → Report an AI concern** lets you email the publisher or open a public issue form about inappropriate output. It does not attach or send your manuscript automatically; you choose what to include.

The writing walkthrough lives beneath the actual workspace, with highlights on the real controls. **Help → Writing tutorial** opens a separate practice manuscript with a short first chapter. Your other projects remain in their tabs. The user creates chapter two, then the walkthrough types:

> There was once a software called Wraiter, that was used to integrate AI in authors' workflows. One day

Pressing the configured suggestion shortcut sends a real request to the configured autocomplete provider. The guide explains one-character acceptance (Right), one-word acceptance (Ctrl+Right), full acceptance (Tab), cancellation/dismissal (Escape), retry and free practice. It then selects “software” for a real rephrasing request. Subsequent lessons cover undo/redo, correction, private notes versus writing voice, enabled references, an actual assistant editing request, history, find, page/focus views, saving and export. The coach reads the current shortcut bindings. It advances from successful operations, with explicit skip options for most lessons; it does not substitute simulated AI when a connection fails.

AI requests in the walkthrough use the chosen provider's normal allowance. Background automatic suggestions pause while a tutorial session owns that practice manuscript, without changing the saved preference. Only user-requested AI runs. Tutorial wording and background references are synthetic; other documents and private notes are excluded. Writing-voice preferences are now included in side-assistant requests as well as inline writing help.

**Pause** keeps the current lesson and practice text across restart. Switching to another project suspends the walkthrough and stops any introductory typing; **Return to walkthrough** resumes in the practice tab. Closing that tab or starting with a clean workspace preserves its draft through normal recovery; reopening the guide can create a fresh practice document if the tab is gone. **End tour** finishes without deleting the practice manuscript. At the end, keep writing there or return to the project you started from. Restart it anytime through Help. Existing users who already finished the former tutorial can open the new one from Help.

Claude Code uses its own saved account, with host tools, MCP servers and hooks disabled for writing requests. WRAITER's existing document agent validates and applies requested edits, which remain undoable. Claude model aliases are offered as suggestions, not a claim of account access; the writing test verifies the chosen model. Provider-specific temperature/token controls are not forwarded to the Claude Code CLI.

Official setup references: [Codex installation](https://learn.chatgpt.com/docs/codex/cli), [Claude Code installation](https://code.claude.com/docs/en/setup), [Claude Code CLI options](https://code.claude.com/docs/en/cli-reference). Setup uses fixed provider download addresses and does not run renderer-supplied commands.

## AI behaviour

Enable AI using the toolbar or Ctrl+Shift+Space. Inline suggestions and selection revisions remain previews until accepted. In the side chat, **Enter** sends and **Shift+Enter** inserts a new line. New messages follow the scroll position to the bottom. Conversations and their selected session are project data in WRAITER saves (and native-file companion state), but are excluded from manuscript exports and prose revision checkpoints. A direct editing request applies the completed batch automatically, with an **Undo assistant edit** button and a single persistent undo entry.

| Action | Default shortcut |
|---|---|
| Request autocomplete at the cursor | Tab |
| Rephrase only selected text | Select text, then Tab |
| Choose a rephrasing alternative | Up / Down arrow |
| Accept the highlighted alternative | Enter / Tab |
| Accept the displayed suggestion/revision | Tab |
| Accept next suggested character | Right arrow |
| Accept next suggested word | Ctrl+Right |
| Reject a preview / cancel a request | Escape |
| Correct selected spelling and grammar | Ctrl+Alt+G |
| Rephrase selected text | Ctrl+Alt+R |
| Enable/disable AI | Ctrl+Shift+Space |
| Enable/disable automatic suggestions | Ctrl+Alt+Space |
| Save / save as | Ctrl+S / Ctrl+Shift+S |
| New / open | Ctrl+N / Ctrl+O |
| Find / replace | Ctrl+F / Ctrl+H |
| Go to a numbered paragraph | Ctrl+G |
| Settings / focus view | Ctrl+, / F11 |
| Save a version | Ctrl+Alt+S |
| Insert a manual page break | Ctrl+Enter |

Change these in **Settings → Keyboard shortcuts**. Suggest and Accept deliberately share Tab because they operate in different states. Standard rich-text shortcuts such as Ctrl+B and Ctrl+Z remain available.

Autocomplete receives only text before the cursor. Its configurable context budget retains an opening excerpt and recent prose. Correction receives the selected text and up to ten nearby words on each side; ranked rephrasing/translation receives up to eighty on each side to judge the surrounding sentence. Bracketed instructions within a selection are treated as editing guidance and excluded from the requested replacement. Escape retains the selection; requesting again discourages repetition of rejected alternatives without reducing suggestion length.

Before displaying a continuation, WRAITER checks for recognizable model instructions, reasoning, task-status replies, and commentary such as a trailing `TECHNIQUE:` explanation. It removes clear commentary after usable prose and rejects unusable replies. Local models get one automatic retry with more explicit instructions; if that also fails, an error appears without a suggestion. These checks catch common output mistakes, but the model still determines the quality and continuity of the story.

Repeated passages are rejected even when the model changes quotation marks, punctuation, or capitalization. Local continuations also estimate the combined space needed for instructions, references, story context, and the response. When that exceeds the local window, WRAITER shortens reference excerpts first, then older story text while keeping the text nearest the cursor. Rejected-suggestion history can also be shortened. Model context limits are checked when metadata is available. A detected loop or a reported context-window error gets one retry with less context where possible; repetition alone does not establish that the window was exceeded.

Automatic context reductions show a persistent, dismissible notice beside the continuation controls. The notice remains through the preview or a failed request, and clears when you dismiss/cancel the suggestion, start a new request, or change chapters or projects. Only the text sent for that request is reduced: reference files, enabled choices, your manuscript, and saved context settings stay intact. The budget uses a token estimate with reserved space for the response; it is not the selected model's exact tokenizer. If the writing instructions and nearby scene cannot fit, WRAITER reports that instead of silently discarding them.

Selection rephrasing, translation, and correction present alternatives in a dropdown beside the selection. Each option can include a short model-generated note beneath it explaining its tone, emphasis, or shade of meaning in the surrounding sentence. Translation notes explain the translated wording's nuance or ambiguity; correction notes describe the spelling or grammar change. The notes arrive with the alternatives in the same AI request and reflect the model's reading of the context. **Up/Down** changes the highlighted option, **Enter or Tab** accepts it, **Escape** dismisses the list, and clicking an option accepts it. **More alternatives** requests another set. One to three stars represent the model's editorial judgment of contextual fit, with ties allowed; they are not confidence probabilities. Models that omit notes still show their replacements; a single plain replacement is shown as Unrated. Descriptions, ratings and unaccepted alternatives never enter the manuscript. Acceptance replaces only the selected text and remains one undo action.

Under **Settings → Writing AI → Selection suggestions**, set independent targets for **Translation suggestions**, **Correction suggestions**, and **Rephrasing suggestions**, from 1 to 8 each. Defaults are 3 translations, 1 correction, and 3 rephrasings. The model uses the translation target when the selection needs translating into the document language; otherwise it uses the target for the requested correction or rephrasing. It may return fewer useful choices instead of forcing redundant alternatives. Correction choices remain limited to spelling, punctuation, and necessary grammar. These targets also apply to **More alternatives** and vibe-guided rephrasing. **Suggestion length (words)** controls continuations separately, and **Maximum output tokens** still caps the model's response length.

**Current phrase rating:** in the dropdown header shows how the model rates your unchanged selection on the same three-star scale as its alternatives, including any submitted vibe. Your wording can score higher than the replacements or tie with them; **Highest rated** and **Tied highest** compare it with the shown alternatives when all have ratings. If the model offers no different wording, the dropdown still shows the original rating, and **Enter or Tab** keeps your phrase without editing it. **More alternatives** and **Describe your vibe** remain available. Models that omit the original rating show **Unrated**; the app never infers a score from a replacement.

**Describe your vibe**, beside **More alternatives**, opens a text field in the dropdown. Describe the feeling, imagery, emphasis, or point of view you want, then choose **Find alternatives**. For example: “I want the reader to feel the sense of avian navigation through her eyes.” The model receives this guidance with the original selection and its nearby context; the new options remain previews until accepted. **More alternatives** keeps using the submitted vibe for that selection, and reopening the field lets you revise it. **Cancel** or **Escape** while editing returns to the current options without sending a request. Starting a fresh selection request clears the previous vibe. The description itself is never inserted into the manuscript or saved as a writing-voice preference.

A three-dot indicator marks a pending request. When text typed during generation matches the start of a continuation, only its untyped remainder is shown. Incompatible edits invalidate the pending result. Typing over a displayed revision resumes after the original selected text. Previews do not affect word counts, saved files, or exports. Accepted revisions preserve unchanged marks where possible and can be undone.

Set the document's content language on the status bar. In **Settings → Language**, optionally select a native language; it starts unset. Selecting a native-language word or phrase and requesting a rephrase asks the model to translate it into the document language. No local language-detection claim is made: the selected model interprets the phrase in context.

The side chat can work as an editor across your manuscript: revise passages, make coordinated line edits, check continuity, change emphasis and paragraph formatting, convert BBCode, insert or reorganise paragraphs, and create, split, merge, reorder or remove chapters. It can also change the manuscript title, subtitle, language and document formatting defaults. Requests for an opinion or diagnosis can be answered without editing; an editing request authorises the assistant to make changes within the scope you describe. Private notes and application settings stay outside its tools.

Every completed editing request is recorded as **one undo step**. The chat shows a summary derived from the actual document changes, followed by **Review changes** and **Undo assistant edit**. Review changes opens the saved before-and-after text, formatting and chapter changes. **Revert this assistant edit** can reverse an older batch while preserving subsequent work in untouched chapters or fields. If later work overlaps its changes, WRAITER leaves everything intact and directs you to the report or Revision history. Reverts are also undoable. The report and edit history survive saving and restarting WRAITER.

Selecting text limits chat edits to that selection, including when the model requests a wider scope. Chapter and document restructuring require the selection to be cleared. Existing formatting is visible to the assistant, and the text tools preserve formatting outside the requested changes. For example, “Convert the BBCode to formatting” can turn balanced, nested italic/bold/underline tags into native formatting while retaining the words. Unsupported tags remain literal, and unbalanced supported tags stop the conversion without applying it.

You can keep writing in untouched chapters while an editing request runs. WRAITER checks the saved source of every changed field before applying the batch and rejects conflicting edits. Switching project tabs keeps the request attached to its originating manuscript; completed changes apply when you return. Cancellation or a failed request applies no partial batch. The assistant can read the manuscript, enabled references and earlier messages in pages instead of assuming the initial context includes everything. Large tasks have room for 64 model rounds and 512 document-tool calls, with bulk passage revisions available. It still cannot operate arbitrary files or run shell commands.

## Connections and task models

**Settings → AI connections** assigns a separate provider and model to autocomplete, correction, rephrasing/translation, proofreading review, and writing chat.

- **Codex:** detects installed Codex, reuses its saved account, and starts a persistent hidden connection. No terminal or repeated login is needed when an account is already available. Model discovery is automatic. Browser sign-in is offered only when an account is missing. Reference context is cached and each request gets an isolated fork.
- **Claude Code:** uses the helper application's saved account. Setup can install the helper, start sign-in and verify a real response. Writing requests disable host tools, hooks and MCP servers; WRAITER applies its own validated document edits.
- **Local models (managed):** WRAITER starts its own hidden engine when needed, using either an optional portable download or an installed Ollama executable. Reuses downloaded models and supports individual task assignments. No separate Ollama app or manually started service is required.
- **Ollama:** discovers installed models. Connect can start an installed local service automatically. Auto mode tries structured output and falls back to raw generation for unsupported models; Guided and Raw can be chosen explicitly. Context sizing, keepalive, temperature, token limit, and reasoning controls are supported.
- **OpenAI:** Responses API with an API key and model discovery.
- **Claude API:** Anthropic Messages API with an API key; this does not connect a Claude Code subscription.
- **Compatible API / xAI:** chat-completions compatible endpoints with an optional API key.

API keys are encrypted in per-user application settings and scoped to the provider endpoint; they are never stored in manuscripts. Connection checks discover availability without generating prose. Actual cloud requests use the selected account's allowance or billing. Codex offers reasoning effort, but its app-server does not expose temperature or token caps; the requested suggestion-word limit still applies. Some API providers/models do not implement reasoning controls.

Private notes and passage comment bodies are excluded from AI requests. Writing-voice instructions and enabled references are included. Reference attachments support Markdown and plain text, up to 20 files. Inline suggestions use up to 48,000 combined reference characters. Chat can read the full enabled references in sections (up to 2 MB per linked file). Linked files refresh saved edits; older embedded-only references continue to work. Missing or untrusted imported links are skipped with a notice instead of silently using stale content.

## Local models

Open **Settings → Local models**. Existing Ollama models are listed directly from their manifests and blobs, without starting the engine. WRAITER detects `OLLAMA_MODELS` from the process and Windows user/machine environment, then falls back to `%USERPROFILE%\.ollama\models`. Use the detected folder, WRAITER's own folder, or a folder selected through the native chooser. Switching folders does not move or delete files.

- **Engine and model storage:** automatic selection prefers a WRAITER portable runtime, then installed Ollama. Check the official engine's version and download size, then install it if desired. The standard Windows x64 v0.34.0 archive tested for this release is about 1.4 GiB; AMD ROCm libraries are an optional additional package. Runtime size is separate from model sizes. Downloads are streamed, checked against the official SHA-256 digest, and validated before ZIP extraction. A failed or cancelled installation preserves the previous active engine and removes only its newly created staging folder.
- **On this computer:** search downloaded models, inspect completeness and loaded GPU memory, unload a model, and assign it to autocomplete, correction, rephrase/translation, proofreading, chat, or all tasks. Save Settings keeps task assignments; storage and resource changes apply immediately.
- **Download models:** choose a small starting model or enter a public Ollama model name. Check its current size before downloading. Progress and cancellation are available. Downloads do not overwrite an already registered model name.
- **Add GGUF file:** choose a GGUF v2/v3 file and give it a model name. WRAITER hashes and registers it with the local engine, reusing identical blobs when available. Registration may require another on-disk copy; the selected original is preserved. The model architecture must be supported by the selected Ollama version. Arbitrary PyTorch/Safetensors files and multi-file GGUF sets are not supported by this chooser.
- **Memory and acceleration:** automatic GPU selection, a detected NVIDIA GPU, or CPU only; context size; idle unload delay; and one to three loaded models. Larger contexts need additional memory beyond the file size. Loading, generation and out-of-memory messages appear in the UI. Small models can be less reliable at structured agent actions.

The owned engine listens on a private loopback port, with cloud execution disabled. WRAITER stops that engine and its runners on normal exit without shutting down unrelated Ollama services. Models remain on disk. Once the engine and models are present, inference works offline; checking catalogs and downloading requires internet access. The existing **Ollama** connection remains available for independently managed or remote servers.

Runtime downloads come from [Ollama's official Windows releases](https://github.com/ollama/ollama/releases). See the official [Windows runtime documentation](https://docs.ollama.com/windows), [model storage FAQ](https://docs.ollama.com/faq), and [GGUF import documentation](https://docs.ollama.com/import). Ollama and its runtime dependencies retain their own licenses; model publishers set their model licenses. Windows x64 NVIDIA inference was tested here; AMD and ARM64 packages have not been tested on hardware, and WRAITER currently ships only a Windows x64 build.

## Editing history and Git versions

WRAITER checks the active file for external changes when you return to the window and periodically while it is visible. The warning offers **Load modified version**, **Locate file…**, and **Save a copy**. You can also use **File → Refresh from disk** or the refresh button beside Save at any time. Refresh reads the saved file again, including when WRAITER has cached an unsaved draft.

If the document or a containing folder was moved or renamed, refresh opens a file picker. Select the file in its new location; WRAITER replaces the current tab's document and uses that path for later saves. **Locate file…** also lets you choose the location directly. Canceling, selecting an unreadable file, or a file changing again during import leaves your current draft open. A file already open in another tab cannot be attached a second time.

Before replacing the tab, WRAITER preserves your complete current draft in **File → Open recent**, with “before reload” in its filename. Office and text refreshes retain private notes, references, writing instructions and assistant conversations. The loaded version starts a fresh undo history so earlier edits cannot overwrite the external changes.

**View → Revision history → Every edit** lists text, formatting, chapter, and document-setting actions with timestamps and before/after details. Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z work across chapter switches and application restarts. Ordinary typing and deletion are grouped into word-sized undo steps; pauses, punctuation, caret moves, and other edits start a new step. A multi-step replacement or assistant batch remains one undo operation. New typing after undo starts a new path, while abandoned edits remain visible in the audit trail. History begins with edits made in 0.3; earlier keystrokes cannot be reconstructed.

The journal appends immutable events and flushes them before a recovery snapshot can reference them. If an interruption occurs between those writes, startup replays the complete later events. A corrupt or mismatched journal is preserved alongside a document snapshot before a fresh undo chain begins; the app reports this instead of replaying unrelated edits. Atomic history does not depend on Git.

Source history is stored in this application's repository. Manuscript history is separate: each document receives a local Git repository beneath WRAITER's application-data directory. It records structured text, marks, chapter order, notes, and references without adding manuscript folders to the application's source repository.

Named saves, document switches, and editing checkpoints create versions. Automatic checkpoints occur after 20 seconds idle or two minutes of continuous editing once roughly 40 words have changed, or after a chapter, paragraph, or manuscript structure change. The **Checkpoints** tab shows your current path with the newest version first. **Open history map** shows all writing paths. Select a saved version and choose **Read this version** to preview it. **Continue from here** saves your current draft and starts a separate path from the selected version. Both paths remain available, and you can undo the restore. **Save version** creates a named checkpoint at any time.

When AI writing assistance is enabled, WRAITER sends bounded excerpts of the changes to the **Version summaries** model selected under **Settings → Connections**. The model supplies a short label and summary that appear beside the affected chapter in the tree. A factual label is saved immediately and remains available when the model is offline, busy, or cancelled. A title you typed for a manual checkpoint stays as written. Git must be installed for checkpoints; atomic editing history, ordinary saving, and recovery still work if it is unavailable.

The desktop **History map** groups older saves by the passage you were writing. The Version summaries model reads excerpts from those versions and names story events, including events later removed from the draft. Before a title is ready, the map shows a line from the passage. Named versions, alternate paths and merges have their own points.

Drag the map to move in any direction. Scroll over a point to zoom there, or select **Fit all** to see the whole manuscript history. At close range, the dots are individual saved versions. You can also select a passage and choose a version from its list. Search for a character, phrase, version name or date to jump directly to a match. **Current draft** brings you back to the version you are writing. **Inspect edits** opens the journal changes for a version. Older versions without matching journal entries show a comparison of the saved chapters.

Choose **Merge into current draft** on a version from an alternate path to bring it into the current draft. **Normal merge** combines independent changes and asks which wording or chapter to keep wherever edits overlap. **AI-assisted merge** uses the chat model to suggest where incoming chapters and passages belong. It considers excerpts from both paths, manuscript notes, writing instructions and enabled references. Review the chronology, adjust the insertion point, and select the wording changes you want. **Apply merge** saves a Git version with both paths as parents. The manuscript changes form one undo step.

History and native-file companion state live in WRAITER's per-user application-data directory, rather than inside office/text files. Copying a native office/text document alone to another computer does not carry its local undo history, private notes, privately added passage comments or assistant chats; use a `.wraiter` save when that project metadata must travel with the manuscript. Comments imported from DOCX or ODT remain in that format when saved. These local records are not a remote backup.

## Formats and present limits

| Format | Support |
|---|---|
| WRAITER | Native editing, saving, recovery, reference links, metadata and formatting |
| ODT / DOCX | Open, edit, and save to the same file; Save as converts between supported formats |
| PDF | Standard A4, desktop-reading and mobile-reading exports; light or dark pages |
| EPUB | Reflowable EPUB 3 export with chapter navigation and embedded supported images |
| HTML | Open/save; styled output with embedded images |
| Plain text / Markdown | Open/save; CommonMark parsing, supported UTF-8/UTF-16 encoding and line-ending preservation |
| BBCode | Export |

Opening an office/text document keeps it attached to its original format. Save and autosave write that format directly; private notes, references and editing state are kept separately. Opening alone or changing private notes does not rewrite the source. WRAITER-generated office files carry non-private chapter boundary metadata, validated against their actual package content before reuse.

If your draft contains text that ODT cannot represent, the last valid office file stays intact and the complete draft remains in local recovery. Save a `.wraiter` copy to preserve that text, or undo the problematic edit and save again. Closing and reopening restores the staged draft and its editing history.

Unsupported office features are detected where possible and described on opening. Until the first compatibility review, changed content is staged safely in recovery. Saving after review preserves the complete original under **Format originals** in application data, plus the preceding-save `.bak` beside the document. New unsupported formatting in a text format also prompts for review before writing. This is direct file-format support, not lossless preservation of every Word/Writer feature: page sections, named styles, headers/footers, comments, tracked changes, footnotes/endnotes, fields, floating objects and advanced layouts may be simplified or omitted. Unrecognized office features can still require manual comparison.

**File → Export** offers full manuscript, one chapter, or selected text, with title/chapter-heading options. Formats include DOCX, ODT, all three PDFs, EPUB, plain text, BBCode `.txt`, Markdown and HTML. Exports exclude private notes, AI context, assistant chats and editing history; Office export can explicitly include passage comments. PDF export performs pagination; page view is a writing surface, not an exact print preview.

Export choices are remembered as you change them, including format, destination, scope, heading options, contents, Office review options and custom PDF settings. They apply across documents and survive restarting WRAITER, even if you close the dialog with Cancel. **Reset to defaults** in the export dialog restores the original choices and remembers that reset. The last chosen chapter is restored when exporting the same manuscript; another document or a removed chapter falls back to the current chapter. A remembered selected-text scope falls back to the full manuscript when nothing is selected. **File → Print** always starts with a PDF preview.

The export dialog chooses the destination automatically when there is one useful action. **DOCX**, **ODT** and **EPUB** show a save button such as **Save ODT file…** without a destination selector. **Discord chat**, **Formatted text · Telegram / email**, and Telegram bot **MarkdownV2** and **HTML** show **Copy to clipboard** directly. Plain text, Markdown, BBCode and HTML document retain **Save to file / Copy to clipboard**; PDFs offer **Save to file / Preview / print**. The submit button always names the action. Clipboard export follows the same manuscript/chapter/selection scope and heading options, without opening a save dialog or changing the manuscript.

**DeviantArt Literature** shows **Copy to clipboard** and copies formatted text with one actual empty line between paragraphs. Paste normally with **Ctrl+V** into DeviantArt’s Literature editor to keep bold, italics, underline, strikethrough, links, headings, lists and quotes. Existing blank paragraphs are normalized so they do not multiply the gap; soft line breaks remain within their paragraph. Named-style emphasis is retained, while fonts, colours and page spacing use DeviantArt’s defaults. Tables become text rows and images become labelled placeholders. A plain-text clipboard fallback keeps the paragraph gaps. See [DeviantArt’s Literature submission guide](https://www.deviantartsupport.com/kb/en/article/how-do-i-submit-literature).

Discord copies basic chat markup. Telegram bot formats copy escaped payloads for the corresponding bot parse mode; ordinary chat does not interpret these as bot markup. For ordinary Telegram Desktop chats and email, choose **Formatted text**: it places HTML formatting and a readable plain-text fallback on the clipboard. Receiving apps determine which formatting survives. The separate **HTML document** option saves a browser-readable file or copies literal HTML source. Chat formats simplify tables and replace images with labelled placeholders; long text is retained in full and may need splitting into several messages.

Formatting references: [Discord chat syntax](https://support.discord.com/hc/en-us/articles/210298617-Markdown-Text-101-Chat-Formatting-Bold-Italic-Underline), [Telegram bot formatting](https://core.telegram.org/bots/api#formatting-options), and [Telegram Desktop HTML clipboard support](https://telegramdesktop.github.io/tdesktop/changelog/). Run `npm run test:clipboard` for the synthetic desktop export regression; it intercepts clipboard writes so the user's clipboard remains intact.

Exact live print pagination and direct Grok Build connections remain future work. Footnotes/endnotes, named styles, local tracked text editing and Office review interchange have supported workflows described above. Complex Office layouts can still need compatibility review. macOS and Linux are not yet packaged or validated.

## Development

Use Node.js and npm. Dependencies are pinned in the lockfile.

```text
npm ci
npm run build
npm start
npm test
npm run test:io
npm run test:app
npm run test:v03
npm run test:v04
npm run test:v05
npm run test:v06
npm run test:proofreading
npm run test:tutorial
npm run test:history-recovery
npm run test:pdf
npm run test:office
npm run package
```

Rebuild before starting Electron after renderer changes. `npm run dev` serves the frontend only; native file and AI features need the Electron shell. Tests use isolated application data and local mock services; recorded smoke tests verify actual Codex and local inference with synthetic prose. `npm run test:local-live` is optional: it needs installed Ollama and an already downloaded `llama3.2:1b`, copies blobs into isolated QA storage, registers a standalone GGUF copy, generates text, and unloads the model. Set `WRAITER_TEST_RUNTIME_ROOT` to a tested Local AI runtime directory to exercise a portable engine. PDF QA needs PyMuPDF; independent office QA also needs LibreOffice. Desktop suites accept `WRAITER_EXECUTABLE` to test the packaged application.

`npm run test:tutorial` exercises the actual editor and provider HTTP path using a local test service. `npm run test:tutorial:live` is opt-in: it sends two short real requests through your saved Codex account, in an isolated WRAITER profile and synthetic manuscript.


## Local grammar and advanced search

**Tools → Spelling and grammar → Spelling and grammar settings… → Local grammar hints while typing** controls offline grammar checking for English and a smaller set of Swedish rules. It is on by default; an existing explicit choice to turn it off is preserved. The English rules check agreement, tense, common word mix-ups, punctuation, and other possible mistakes. Swedish checks include some adjective agreement and verb-form problems. Some checks appear shortly after you pause while the additional rules run in the background. Spelling and grammar work without an internet connection or the optional AI tools. Choose the document language in the status bar; English spelling dictionaries include US, UK, Australian and Canadian variants.

Grammar suggestions have blue underlines and spelling suggestions have red underlines. Hover over one for an explanation, or right-click for alternatives, **Ignore this suggestion**, and **Ignore matching suggestions in this chapter**. For an unfamiliar name or word, choose **Add to dictionary** to remember it on this computer. **Tools → Spelling and grammar → Local grammar review** reviews the current chapter even when live underlines are switched off and shows up to 100 suggestions at a time. The review includes English spelling and grammar; Swedish spelling uses the editor's native right-click menu while Swedish grammar appears in the review. Review can report when some rules could not start; other available checks continue and the app retries. Corrections are never automatic and can be undone. Suggestions can be mistaken, especially in dialogue, names, unusual phrasing, and incomplete sentences, so keep wording you intend.

For grammar, **Add to dictionary** accepts the same words in the same grammatical construction across documents in that language. Adding “did went” also covers “she did not went” and “where did they went?” The checker still flags “did saw” and “have went.” Open **Tools → Spelling and grammar → Dictionary…** to manage entries. To change a grammar entry or reactivate one marked **Inactive**, edit its example sentence and select the suggestion.

For a clear agreement problem with several possible tenses, right-click the underline and choose **Choose verb tense in grammar review…**. Each option shows the wording that will replace the marked text. For example, “dread have started” offers “has started,” “had started,” and “started.” The review also shows less certain local suggestions that are hidden while typing.

**Tools → Spelling and grammar → Spelling and grammar settings… → AI grammar hints while typing** is a separate opt-in, off by default. It automatically checks existing and pasted text throughout the manuscript. Each batch prioritizes unchecked paragraphs on the page you’re reading, even when the cursor is on another page. The rest of the manuscript is checked in the background. Edits are queued after about half a second. New hints appear when your proofreading model responds.

Use **AI grammar sensitivity** to choose how much the inline checker marks. **Freedom writing** marks unmistakable mistakes. **Leasured** also catches probable typos while allowing unusual phrasing for flow. Both accept capitalized words as names and words with periods inside a sentence as abbreviations. **Normal** (the default) also flags likely slips when context makes the correction clear. **Strict** covers subtler probable errors, as in previous versions. **Locked** also flags non-idiomatic expressions. Apply or save the setting to update the underlines in the open manuscript.

**This is AI-heavy.** It uses the **Proofreading** connection under **Settings → Connections**, which can be a local model or a cloud provider. Scanning a manuscript and rechecking edits can use many requests and tokens; cloud providers may charge or consume your allowance, and local models use your computer’s resources. Requests contain batches of up to six manuscript passages (4,000 characters per passage, 12,000 total), without chapter titles, notes, comments, reference files, conversations or writing-voice instructions. Unchanged results are reused during the session at the same sensitivity. Code, paragraphs containing embedded notes or pending tracked changes, and individual sentences longer than 4,000 characters are excluded. The practice tour and manual AI tasks pause automatic checks.

Red underlines mark spelling and typing errors. Blue underlines mark grammar, punctuation, capitalization and word-meaning errors. AI hints use a broken wave. Local hints use a continuous wave. Hover over an AI underline to see the issue type, the model’s explanation and its suggested wording. Move away or press **Esc** to dismiss the preview. [Right-click the underline](#right-click-actions) for a quick correction, or click it to review or ignore the hint. You can also open review from the hint count above the manuscript.

Applying a correction preserves unchanged text runs and comment anchors, follows Track changes when enabled, and can be undone. A correction that would cross an ambiguous formatting or comment boundary is refused for manual review. Hints never change text automatically or appear in saved/exported documents.

**Ignore** remembers the wording you chose to keep at that spot, even after you edit elsewhere or reopen the manuscript. The same wording elsewhere can still receive suggestions. If you change the dismissed wording, the checker can flag the new wording. You can undo an Ignore from the Edit menu. **Apply suggestion** also clears other underlines identified as alternative fixes for the same error. For example, changing “went” to “go” in “did not went” clears a related hint on “did”.

You can keep writing and still click an earlier underline. For example, extending “Her boots was wet” with “in the rain” keeps the suggestion on “was”. Typing the correction yourself clears it. If you change the surrounding wording, the checker reviews the suggestion again and can withdraw it. An AI response that skips a previously flagged error keeps its underline if its supporting text is unchanged. Turn off the setting or AI to stop checks.

Find supports **Regular expression (RE2)** with capture replacements such as `$1`, `$2` and `$&`; `$$` inserts a literal dollar sign. The replacement preview shows the expanded text for each match before a batch is applied. Invalid or unsupported expressions display an error; zero-length matches are skipped. RE2 does not support lookaround or pattern backreferences. Literal search is the default. Searches stay inside a text paragraph; they do not merge chapter, list or table boundaries.

**Tools → Thesaurus** works offline. The English WordNet dictionary and its license are bundled with the application; installed LibreOffice dictionaries can also provide German and Swedish entries.

In **Settings → Connections**, the arrow beside each model field lists every discovered model for that connection, regardless of the text in the field. You can also type a model name directly. Under the configured connection, expand **Advanced: model visibility** and uncheck models to hide them across its task dropdowns. Save or Apply keeps these preferences; Cancel discards edits. Hiding a model leaves existing assignments intact. **Show all models** restores hidden choices. Use **Refresh models** to update discovery.
