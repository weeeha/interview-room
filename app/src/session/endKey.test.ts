import { describe, expect, it } from "vitest";
import { END_KEY_WINDOW_MS, endKeyAction } from "./endKey.ts";

describe("end-session key", () => {
  it("test_one_press_arms_and_a_second_press_ends", () => {
    expect(endKeyAction({ now: 1000, armedAt: undefined, disabled: false })).toBe("arm");
    expect(endKeyAction({ now: 2500, armedAt: 1000, disabled: false })).toBe("end");
  });

  it("test_a_late_second_press_arms_again", () => {
    expect(endKeyAction({ now: 1000 + END_KEY_WINDOW_MS + 1, armedAt: 1000, disabled: false })).toBe("arm");
  });

  it("test_ignored_while_the_end_button_is_disabled", () => {
    expect(endKeyAction({ now: 1000, armedAt: undefined, disabled: true })).toBe("ignore");
    expect(endKeyAction({ now: 1500, armedAt: 1000, disabled: true })).toBe("ignore");
  });
});
