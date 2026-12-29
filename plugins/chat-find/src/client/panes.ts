// Where a find request applies: the main conversation, or one pane of the
// right sidebar (docked or floating). A place is named by ids rather than by
// elements, because switching the pane's tab swaps the element behind it and
// the find bar follows. The selectors here and in page.ts are the plugin's
// only contact with DSH's markup.

/** The main column's transcript; nested `[data-chat-flow]` groups come after it in document order. */
const MAIN_TEXT = '[data-slot="main.conversation"] [data-chat-flow]';
const MAIN = '[data-slot="main.conversation"]';

/** The right column, which stays when its Session changes. */
const RIGHTBAR = '[data-slot="rightbar"]';
const SIDEBAR = '[data-sidebar-right-session]';
/** The section of the pane's selected tab carries the pane's id. */
const PANE = ':is([data-dockkit-pane], [data-dockkit-float])';
/** A side chat, a subagent or any other Session shown in a pane. */
const PANE_CHAT = '[data-chat-flow]';
/** File previews that put their whole loaded text on the page. */
const PANE_DOCUMENT = '[data-textpreview-body] :is([data-document-markdown], [data-textpreview-plain])';
/** DSH's code viewer draws only the lines on screen and brings its own find. */
const CODE_VIEWER = '[data-code-viewer]';

export type Place =
  | { readonly kind: 'main' }
  | { readonly kind: 'pane'; readonly sessionId: string; readonly paneId: string };

export const MAIN_PLACE: Place = { kind: 'main' };

export function samePlace(a: Place, b: Place): boolean {
  if (a.kind === 'main' || b.kind === 'main') return a.kind === b.kind;
  return a.sessionId === b.sessionId && a.paneId === b.paneId;
}

/** The place that owns an element: DSH moves the focus to a pane when it is clicked anywhere. */
export function placeOf(element: Element | null): Place {
  const pane = element?.closest<HTMLElement>(`${SIDEBAR} ${PANE}`);
  const sessionId = pane?.closest<HTMLElement>(SIDEBAR)?.dataset.sidebarRightSession;
  const paneId = pane?.dataset.dockkitPane ?? pane?.dataset.dockkitFloat;
  return sessionId === undefined || paneId === undefined ? MAIN_PLACE : { kind: 'pane', sessionId, paneId };
}

/** The pane's element, or null once it is closed, collapsed or belongs to a Session that left the screen. */
export function paneElement(place: Place): HTMLElement | null {
  if (place.kind === 'main') return null;
  const id = CSS.escape(place.paneId);
  const pane = document.querySelector<HTMLElement>(
    `[data-sidebar-right-session="${CSS.escape(place.sessionId)}"] :is([data-dockkit-pane="${id}"], [data-dockkit-float="${id}"])`,
  );
  return pane !== null && pane.closest('[aria-hidden="true"]') === null && pane.checkVisibility() ? pane : null;
}

/** The text to search at a place, or null when it shows none the page holds. */
export function findRoot(place: Place): Element | null {
  if (place.kind === 'main') return document.querySelector(MAIN_TEXT);
  const pane = paneElement(place);
  return pane?.querySelector(PANE_CHAT) ?? pane?.querySelector(PANE_DOCUMENT) ?? null;
}

/** The box of the pane's selected tab, below the tab strip: where the bar hangs when there is no text to hang over. */
export function paneBody(place: Place): HTMLElement | null {
  const pane = paneElement(place);
  return pane?.querySelector<HTMLElement>('div[data-sidebar-right-tab]') ?? pane;
}

/** DSH's code viewer at a place that has no other text to search. */
export function codeViewer(place: Place): Element | null {
  return findRoot(place) === null ? paneElement(place)?.querySelector(CODE_VIEWER) ?? null : null;
}

/** Open the code viewer's own find, for a request made while its pane, but not its text, has the focus. */
export function openCodeFind(viewer: Element): void {
  const field = viewer.querySelector<HTMLElement>('.cm-search input');
  if (field !== null) field.focus();
  // Its toolbar's find button is the one that names a shortcut. Once the user binds that shortcut to another
  // command no button names one; the find button still comes first.
  else (viewer.querySelector<HTMLElement>('button[aria-keyshortcuts]') ?? viewer.querySelector<HTMLElement>('button'))?.click();
}

/** What a refresh observes: survives turn, Session and tab changes at the place. */
export function watchTarget(place: Place): Element {
  return document.querySelector(place.kind === 'main' ? MAIN : RIGHTBAR) ?? document.body;
}

/** Attributes that move a pane to another tab or hide it, besides changes to the text itself. */
export const PANE_ATTRIBUTES = ['data-dockkit-pane', 'data-dockkit-float', 'data-sidebar-right-session', 'aria-hidden'];
