import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openReviewWindow } from "./expense-review-window";

const open = vi.fn();
const stored = new Map<string, string>();
const storage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => stored.set(key, value),
};

function launch(x = 0, y = 0) {
  const child = Object.assign(new EventTarget(), {
    document: document.implementation.createHTMLDocument(),
    screenX: x, screenY: y, moveTo: vi.fn(), focus: vi.fn(),
  });
  open.mockReturnValueOnce(child);
  const review = openReviewWindow();
  expect(review.popup).toBe(child);
  return { child, restore: review.restorePosition, features: open.mock.calls.at(-1)![2] };
}

describe("지출결의서 보완 창 위치", () => {
  beforeEach(() => {
    open.mockReset().mockReturnValue(null);
    stored.clear();
    vi.stubGlobal("innerWidth", 1200);
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("open", open);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("창을 닫을 때의 위치만 다음 결의서에 적용하며 기본 크기는 유지한다", () => {
    const first = launch();
    expect(first.features).not.toContain("left=");
    first.child.screenX = -850;
    first.child.screenY = 0;
    first.child.dispatchEvent(new Event("pagehide"));
    const second = launch(-850, 0);
    expect(second.features).toContain("width=660,height=480");
    expect(second.features).toContain("left=-850,top=0");
    second.child.screenX = 30;
    second.child.screenY = 75;
    second.child.dispatchEvent(new Event("pagehide"));
    expect(launch().features).toContain("left=30,top=75");
  });

  it("다른 모니터로 자동 이동이 막히면 원래 좌표를 유지하고 사용자가 요청할 때만 권한을 요청한다", async () => {
    const permission = vi.fn().mockRejectedValueOnce(new Error("denied")).mockResolvedValue({});
    vi.stubGlobal("screen", { isExtended: true });
    vi.stubGlobal("getScreenDetails", permission);
    launch(-1200, 80).child.dispatchEvent(new Event("pagehide"));
    const blocked = launch(0, 80);
    expect(permission).not.toHaveBeenCalled();
    await expect(blocked.restore!()).rejects.toThrow("denied");
    expect(blocked.child.moveTo).not.toHaveBeenCalled();
    blocked.child.dispatchEvent(new Event("pagehide"));
    const retry = launch(0, 80);
    await retry.restore!();
    expect(retry.child.moveTo).toHaveBeenCalledWith(-1200, 80);
    expect(launch(-1200, 80).restore).toBeUndefined();
  });

  it("잘못된 좌표나 저장소 차단이 보완 창 열기와 닫기를 방해하지 않는다", () => {
    vi.stubGlobal("localStorage", { getItem: () => '{"left":"0,other=1","top":7}', setItem: vi.fn() });
    expect(launch().features).not.toContain("left=");
    const denied = () => { throw new Error("unavailable"); };
    vi.stubGlobal("localStorage", { getItem: denied, setItem: denied });
    const { child, features } = launch();
    expect(features).not.toContain("left=");
    child.dispatchEvent(new Event("pagehide"));
    expect(openReviewWindow().popup).toBeNull();
  });
});
