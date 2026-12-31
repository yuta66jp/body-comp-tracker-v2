import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeSection } from "./ThemeSection";

it("方向キーで即時反映し、再訪時も1つだけ選択される", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<ThemeSection />);
  expect(screen.getByRole("radio", { name: "システム" })).toBeChecked();
  await user.tab();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("radio", { name: "ダーク" })).toBeChecked();
  expect(document.documentElement).toHaveClass("dark");
  expect(screen.queryByRole("button", { name: /保存/ })).toBeNull();
  unmount();
  render(<ThemeSection />);
  expect(screen.getAllByRole("radio", { checked: true })).toHaveLength(1);
  expect(screen.getByRole("radio", { name: "ダーク" })).toBeChecked();
  await user.click(screen.getByLabelText("ライト"));
  expect(document.documentElement).not.toHaveClass("dark");
});
