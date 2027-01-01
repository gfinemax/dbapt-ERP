import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Updates } from "./updates";
import { markRead } from "./read-news";

vi.mock("./read-news",()=>({markRead:vi.fn()}));

it("keeps NEW after a failed request and confirms only remaining unread items in bulk",async()=>{
  vi.mocked(markRead).mockResolvedValueOnce(false).mockResolvedValue(true);
  const initial=["a","b"].map(id=>({id,date:"2027-01-01",title:id,description:"안내",unread:true}));
  render(<Updates initial={initial}/>);
  fireEvent.click(screen.getAllByText("확인")[0]);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getAllByText("NEW")).toHaveLength(2);
  fireEvent.click(screen.getAllByText("확인")[0]);
  await waitFor(()=>expect(screen.getAllByText("NEW")).toHaveLength(1));
  fireEvent.click(screen.getByText("모두 확인"));
  await waitFor(()=>expect(screen.queryByText("NEW")).toBeNull());
  expect(markRead).toHaveBeenLastCalledWith(["b"]);
});
