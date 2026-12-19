const positionKey = "erp.expense-review.popup-position";
type Position = { left: number; top: number };
type MultiScreenWindow = Window & {
  screen: Screen & { isExtended?: boolean };
  getScreenDetails?: () => Promise<unknown>;
};

// Monitors to the left of or above the primary display have negative coordinates.
function validCoordinate(value: number) {
  return Number.isInteger(value) && Math.abs(value) < 32000;
}

function savedPosition(): Position | undefined {
  try {
    const position = JSON.parse(window.localStorage.getItem(positionKey) ?? "null");
    if (position && validCoordinate(position.left) && validCoordinate(position.top)) {
      return position;
    }
  } catch {
    // Storage may be disabled or contain an invalid value.
  }
}

function coordinates(popup: Window) {
  return { left: Math.round(popup.screenX), top: Math.round(popup.screenY) };
}

function rememberPosition(popup: Window, blocked?: Position) {
  try {
    const { left, top } = coordinates(popup);
    // Don't replace a saved second-monitor position with the browser's forced placement.
    if (blocked && blocked.left === left && blocked.top === top) return;
    if (validCoordinate(left) && validCoordinate(top)) {
      window.localStorage.setItem(positionKey, JSON.stringify({ left, top }));
    }
  } catch {
    // Closing a review must work even when browser storage is unavailable.
  }
}

// Open synchronously in the user's click, before lazy imports or server reads.
export function openReviewWindow(): { popup: Window | null; restorePosition?: () => Promise<void> } {
  let popup: Window | null = null;
  let restorePosition: (() => Promise<void>) | undefined;
  if (window.innerWidth > 760) {
    try {
      const saved = savedPosition();
      const placement = saved ? `,left=${saved.left},top=${saved.top}` : "";
      popup = window.open("about:blank", "_blank", "popup,width=660,height=480,resizable=yes,scrollbars=yes" + placement);
      if (popup) {
        popup.opener = null;
        popup.document.title = "지출결의서 보완";
        popup.document.documentElement.lang = "ko";
        const child = popup;
        const start = coordinates(child);
        const host = window as MultiScreenWindow;
        if (saved && host.screen.isExtended && host.getScreenDetails &&
          (start.left !== saved.left || start.top !== saved.top)) {
          // Only request multi-screen access after an explicit click.
          const requestScreens = host.getScreenDetails.bind(host);
          restorePosition = async () => {
            await requestScreens();
            if (child.closed) return;
            child.moveTo(saved.left, saved.top);
            child.focus();
          };
        }
        const blocked = restorePosition ? start : undefined;
        child.addEventListener("pagehide", () => rememberPosition(child, blocked), { once: true });
      }
    } catch {
      popup?.close();
      popup = null;
    }
  }
  return { popup, restorePosition };
}
