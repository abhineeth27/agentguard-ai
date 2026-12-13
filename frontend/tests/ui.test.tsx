import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignIn } from "../src/App";
import { Overview } from "../src/Overview";
import { PolicyForm } from "../src/Policies";
import { Playground } from "../src/AgentPages";
import { Incidents } from "../src/SecurityPages";
import { authenticate, api } from "../src/api";

const { lookup } = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock("../src/hooks", () => ({
  useApi: (endpoint: string, revision = 0) => lookup(endpoint, revision),
}));
vi.mock("../src/api", () => ({
  authenticate: vi.fn(),
  refresh: vi.fn(),
  setSession: vi.fn(),
  subscribe: vi.fn(),
  signOut: vi.fn(),
  api: { post: vi.fn() },
  errorMessage: () => "Request failed. Please retry.",
}));
vi.mock("recharts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("recharts")>()),
  ResponsiveContainer: () => <div data-testid="chart" />,
}));

const data = (value?: unknown, error = "") => ({
  data: value,
  loading: false,
  error,
  reload: vi.fn(),
});
const inRouter = (element: React.ReactElement) =>
  render(<MemoryRouter>{element}</MemoryRouter>);
const agent = {
  id: "research",
  name: "Research Assistant",
  active: true,
  can_run: true,
  tools: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  lookup.mockReturnValue(data([]));
});

describe("AgentGuard screens", () => {
  it("submits login credentials", async () => {
    vi.mocked(authenticate).mockResolvedValue();
    inRouter(<SignIn />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "agent@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "fixture-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() =>
      expect(authenticate).toHaveBeenCalledWith(
        "login",
        "agent@example.test",
        "fixture-password",
      ),
    );
  });
  it("shows a retryable API error", () => {
    lookup.mockReturnValue(data(undefined, "Request failed. Please retry."));
    inRouter(<Overview staff revision={0} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Request failed.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  });
  it("shows dashboard statistics from the API", () => {
    lookup.mockReturnValue(
      data({
        total_requests: 9876,
        active_agents: 12,
        blocked_requests: 61,
        detected_threats: 62,
        open_incidents: 3,
        average_latency_ms: 11,
        decisions: { ALLOW: 9815, BLOCK: 61 },
        severities: { critical: 62 },
        requests_over_time: [],
        recent_events: [],
      }),
    );
    inRouter(<Overview staff revision={0} />);
    expect(screen.getByText("9,876")).toBeInTheDocument();
    expect(screen.getByText("Threat severity")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View audit log" }),
    ).toHaveAttribute("href", "/audit");
  });
  it("validates and submits declarative policy conditions", () => {
    const submit = vi.fn();
    render(
      <PolicyForm
        initialValue={{
          name: "Fixture",
          description: "",
          roles: [],
          priority: 100,
          stage: "input",
          conditions: "broken",
          action: "BLOCK",
          enabled: true,
          global_scope: true,
        }}
        submit={submit}
        cancel={() => {}}
        error=""
        busy={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save policy" }));
    expect(screen.getByRole("alert")).toHaveTextContent("valid JSON object");
    fireEvent.change(screen.getByLabelText("Conditions (JSON)"), {
      target: { value: '{"min_risk":90}' },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save policy" }));
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ conditions: { min_risk: 90 } }),
    );
  });
  it("runs a prompt and renders the gateway response", async () => {
    lookup.mockImplementation((endpoint: string) =>
      data(endpoint === "/agents" ? [agent] : []),
    );
    vi.mocked(api.post).mockResolvedValue({
      data: {
        execution: {
          id: "run",
          agent_id: "research",
          decision: "ALLOW",
          risk: 0,
          latency_ms: 2,
          response: "Synthetic result.",
          correlation_id: "correlation",
        },
        executions: [],
        tools: [],
      },
    });
    inRouter(<Playground />);
    fireEvent.change(screen.getByLabelText("Prompt"), {
      target: { value: "Summarize fixture notes." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Run agent" }));
    expect(await screen.findByText("Synthetic result.")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith(
      "/agents/research/run",
      expect.objectContaining({ prompt: "Summarize fixture notes." }),
    );
  });
  it("sends selected incident filters to the API", () => {
    inRouter(<Incidents revision={0} />);
    fireEvent.change(screen.getByLabelText("Severity"), {
      target: { value: "critical" },
    });
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "Resolved" },
    });
    expect(lookup).toHaveBeenCalledWith(
      "/incidents?severity=critical&status=Resolved&offset=0",
      0,
    );
  });
});
