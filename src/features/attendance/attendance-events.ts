// Broadcast invalidation only. Each tab reloads using its own authenticated session.
export const attendanceChanged = "erp-attendance-changed";
export const beforeLogout = "erp-before-logout";
// Different BroadcastChannel objects in the same tab also receive each other's messages.
const sender = Math.random().toString(36);

export function subscribeToChanges(refresh:()=>void) {
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const channel = new BroadcastChannel(attendanceChanged);
      channel.onmessage = event => { if(event.data !== sender) refresh(); };
      return () => channel.close();
    } catch { /* Cross-tab storage may be blocked. */ }
  }
  return () => {};
}

export function notifyAttendanceChanged() {
  window.dispatchEvent(new Event(attendanceChanged));
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(attendanceChanged);
    channel.postMessage(sender);
    channel.close();
  } catch { /* Local refresh is enough when cross-tab storage is restricted. */ }
}

export function requestLogout(proceed: () => void) {
  const event = new CustomEvent(beforeLogout, { cancelable:true, detail:proceed });
  if (window.dispatchEvent(event)) proceed();
}
