import { describe, expect, it } from "vitest";
import { reimbursementCookie } from "@/features/finance/reimbursement-auth";
import { POST } from "./route";

describe("ERP logout", () => {
  const url = "https://erp.example.test/api/auth/logout";

  it("clears the session without fetching a redirect for the interactive button", async () => {
    const response = await POST(new Request(url, {
      method: "POST",
      headers: { Origin: "https://erp.example.test", "Sec-Fetch-Site": "same-origin", Accept: "application/json" },
    }));
    expect(response.status).toBe(204);
    expect(response.headers.has("Location")).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.cookies.get(reimbursementCookie)).toMatchObject({ value: "", path: "/", expires: new Date(0) });
  });

  it("expires the session cookie at the root and returns the browser to sign-in", async () => {
    const response = await POST(new Request(url, {
      method: "POST",
      headers: { Origin: "https://erp.example.test", "Sec-Fetch-Site": "same-origin" },
    }));

    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.cookies.get(reimbursementCookie)).toMatchObject({ value: "", path: "/", expires: new Date(0) });
  });

  it("rejects logout posted from a different origin without clearing the session", async () => {
    const response = await POST(new Request(url, {
      method: "POST",
      headers: { Origin: "https://other.example.test", "Sec-Fetch-Site": "same-site" },
    }));

    expect(response.status).toBe(403);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });
});
