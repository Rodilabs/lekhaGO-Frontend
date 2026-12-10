import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/auth", () => ({
  useAuth: () => ({ businessId: "b1", canViewFeature: () => true }),
}));

vi.mock("../lib/api", () => ({
  api: {
    getTaskNotificationSummary: vi.fn(),
    markTaskNotificationsRead: vi.fn(),
  },
}));

describe("useTaskNotifications single-flight", () => {
  let useTaskNotifications;
  let api;

  beforeEach(async () => {
    vi.resetModules();
    ({ useTaskNotifications } = await import("./useTaskNotifications"));
    ({ api } = await import("../lib/api"));
    api.getTaskNotificationSummary.mockReset();
    api.getTaskNotificationSummary.mockResolvedValue({
      unreadActivityCount: 3,
      counters: {},
      recentActivities: [],
    });
  });

  it("mounting two instances (Topbar + Dashboard) issues a single summary request", async () => {
    function TwoInstances() {
      const a = useTaskNotifications();
      const b = useTaskNotifications();
      return (
        <div>
          {a.summary.unreadActivityCount}-{b.summary.unreadActivityCount}
        </div>
      );
    }

    render(<TwoInstances />);

    await waitFor(() => {
      expect(api.getTaskNotificationSummary).toHaveBeenCalledTimes(1);
    });
  });

  it("a later mount reuses the fresh shared summary without refetching", async () => {
    function OneInstance() {
      const { summary } = useTaskNotifications();
      return <div>{summary.unreadActivityCount}</div>;
    }

    const { unmount } = render(<OneInstance />);
    await waitFor(() => {
      expect(api.getTaskNotificationSummary).toHaveBeenCalledTimes(1);
    });
    unmount();

    render(<OneInstance />);
    await act(async () => {});

    expect(api.getTaskNotificationSummary).toHaveBeenCalledTimes(1);
  });
});
