import {
  Activity,
  ArrowUpRight,
  Bot,
  CalendarDays,
  Gauge,
  Radar,
  ShieldAlert,
  ShieldOff,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Link } from "react-router-dom";
import { useApi } from "./hooks";
import type { Dashboard } from "./types";
import { EventsTable, PageTitle, Panel, State, name } from "./ui";

const colors: Record<string, string> = {
  ALLOW: "#35d2a0",
  BLOCK: "#f16e80",
  REDACT: "#6299ff",
  WARN: "#f3ba65",
  critical: "#f16e80",
  high: "#f29a72",
  medium: "#ebbf69",
  low: "#649bff",
};
export function Overview({
  revision,
  staff,
}: {
  revision: number;
  staff: boolean;
}) {
  const { data, error, loading, reload } = useApi<Dashboard>(
    "/dashboard",
    revision,
  );
  return (
    <>
      <PageTitle
        title="Security overview"
        description="Monitor agent activity, policy enforcement, and security incidents."
      >
        <span className="date-pill">
          <CalendarDays size={16} /> 24-hour activity chart
        </span>
      </PageTitle>
      {error && <State error={error} retry={reload} />}
      {!data ? (
        !error && <State loading={loading} />
      ) : (
        <OverviewData data={data} staff={staff} />
      )}
    </>
  );
}

function OverviewData({ data, staff }: { data: Dashboard; staff: boolean }) {
  const stats = [
    {
      title: "Total AI requests",
      value: data.total_requests,
      icon: Activity,
      tone: "blue",
    },
    {
      title: "Active agents",
      value: data.active_agents,
      icon: Bot,
      tone: "teal",
    },
    {
      title: "Blocked requests",
      value: data.blocked_requests,
      icon: ShieldOff,
      tone: "red",
    },
    {
      title: "Detected threats",
      value: data.detected_threats,
      icon: Radar,
      tone: "amber",
    },
    ...(data.open_incidents === null
      ? []
      : [
          {
            title: "Open incidents",
            value: data.open_incidents,
            icon: ShieldAlert,
            tone: "orange",
          },
        ]),
    {
      title: "Avg. latency",
      value: data.average_latency_ms.toLocaleString(),
      unit: "ms",
      icon: Gauge,
      tone: "blue",
    },
  ];
  const decisionRows = Object.entries(data.decisions).map(([key, count]) => ({
    name: name(key.toLowerCase()),
    color: colors[key],
    count,
  }));
  const threatRows = ["critical", "high", "medium", "low"].map((key) => ({
    key,
    count: data.severities[key] || 0,
  }));
  const max = Math.max(1, ...threatRows.map(({ count }) => count));
  return (
    <>
      <div className="stat-grid">
        {stats.map(({ title, value, unit, tone, icon: Icon }) => (
          <section className="stat panel" key={title}>
            <div className={"metric-icon " + tone}>
              <Icon size={18} />
            </div>
            <p>{title}</p>
            <div className="stat-value">
              {value.toLocaleString()}
              {unit && <small> {unit}</small>}
            </div>
          </section>
        ))}
      </div>
      <div className="overview-grid">
        <Panel
          title="Request activity"
          subtitle="AI requests by two-hour interval"
          extra={
            <span className="chart-legend">
              <i /> Requests
            </span>
          }
        >
          <div className="chart chart-area">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data.requests_over_time}
                margin={{ top: 12, right: 18, left: -21, bottom: 1 }}
              >
                <defs>
                  <linearGradient
                    id="requests-fill"
                    x1="0"
                    x2="0"
                    y1="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor="#5488ff" stopOpacity={0.35} />
                    <stop
                      offset="100%"
                      stopColor="#5488ff"
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#232e42"
                  vertical={false}
                  strokeDasharray="3 4"
                />
                <XAxis
                  dataKey="timestamp"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={11}
                  minTickGap={26}
                  tickFormatter={(value: string) =>
                    new Date(value).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })
                  }
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                  tickMargin={6}
                />
                <Tooltip
                  labelFormatter={(value: string) =>
                    new Date(value).toLocaleString()
                  }
                />
                <Area
                  dataKey="count"
                  name="Requests"
                  type="monotone"
                  stroke="#6b9aff"
                  strokeWidth={2.3}
                  fill="url(#requests-fill)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel
          title="Policy decisions"
          subtitle="Distribution across recorded requests"
        >
          {decisionRows.length ? (
            <>
              <div className="chart donut">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={decisionRows}
                      dataKey="count"
                      nameKey="name"
                      innerRadius="63%"
                      outerRadius="88%"
                      paddingAngle={3}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {decisionRows.map((row) => (
                        <Cell key={row.name} fill={row.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center">
                  <strong>{data.total_requests}</strong>
                  <span>Requests</span>
                </div>
              </div>
              <div className="decision-legend">
                {decisionRows.map((row) => (
                  <span key={row.name}>
                    <i style={{ background: row.color }} />
                    {row.name}
                    <strong>{row.count}</strong>
                  </span>
                ))}
              </div>
            </>
          ) : (
            <State empty="Policy decisions will appear after the first request." />
          )}
        </Panel>
      </div>
      <div className="overview-grid bottom-grid">
        <Panel
          title="Recent security events"
          subtitle="Latest events captured by the gateway"
          extra={
            staff && (
              <Link className="text-button" to="/audit">
                View audit log <ArrowUpRight size={15} />
              </Link>
            )
          }
        >
          <EventsTable events={data.recent_events} />
        </Panel>
        <Panel
          title="Threat severity"
          subtitle="Recorded detections by severity"
        >
          <div className="threat-list">
            {threatRows.map(({ key, count }) => (
              <div key={key}>
                <div>
                  <span>{name(key)}</span>
                  <strong>{count}</strong>
                </div>
                <div className="bar-track">
                  <i
                    style={{
                      width: (count / max) * 100 + "%",
                      background: colors[key],
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          {staff && (
            <Link className="text-button panel-link" to="/incidents">
              Review incidents <ArrowUpRight size={15} />
            </Link>
          )}
        </Panel>
      </div>
    </>
  );
}
