// Open synchronously in the user's click, before lazy imports or server reads.
export function openReviewWindow() {
  let popup: Window | null = null;
  if (window.innerWidth > 760) {
    try {
      popup = window.open("about:blank", "_blank", "popup,width=1000,height=740,resizable=yes,scrollbars=yes");
      if (popup) {
        popup.opener = null;
        popup.document.title = "지출결의서 보완";
        popup.document.documentElement.lang = "ko";
      }
    } catch {
      popup?.close();
      popup = null;
    }
  }
  return { popup };
}
