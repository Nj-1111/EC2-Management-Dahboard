import { useEffect, useState } from "react";
import "./App.css";

const API = "";

const COMMON_INSTANCE_TYPES = [
  "t2.micro", "t2.small", "t2.medium",
  "t3.micro", "t3.small", "t3.medium", "t3.large",
  "t3a.micro", "t3a.small", "t3a.medium",
  "m5.large", "m5.xlarge",
  "c5.large", "c5.xlarge",
];

const REGION_LABELS = {
  "us-east-1": "US East (N. Virginia)",
  "us-east-2": "US East (Ohio)",
  "us-west-1": "US West (N. California)",
  "us-west-2": "US West (Oregon)",
  "ap-south-1": "Asia Pacific (Mumbai)",
  "ap-southeast-1": "Asia Pacific (Singapore)",
  "ap-southeast-2": "Asia Pacific (Sydney)",
  "ap-northeast-1": "Asia Pacific (Tokyo)",
  "ap-northeast-2": "Asia Pacific (Seoul)",
  "eu-west-1": "Europe (Ireland)",
  "eu-west-2": "Europe (London)",
  "eu-west-3": "Europe (Paris)",
  "eu-central-1": "Europe (Frankfurt)",
  "eu-north-1": "Europe (Stockholm)",
  "ca-central-1": "Canada (Central)",
  "sa-east-1": "South America (São Paulo)",
};

const regionLabel = (r) => REGION_LABELS[r] ? `${REGION_LABELS[r]} — ${r}` : r;

export default function App() {
  const [instances, setInstances] = useState([]);
  const [region, setRegion] = useState("ap-south-1");
  const [regions, setRegions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [showLaunch, setShowLaunch] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  // Load region list once
  useEffect(() => {
    fetch(`${API}/api/regions`)
      .then((r) => r.json())
      .then((d) => {
        setRegions(d.regions || []);
        if (d.default) setRegion(d.default);
      })
      .catch(() => {});
  }, []);

  const fetchInstances = async (r = region) => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/instances?region=${r}`);
      const data = await res.json();
      setInstances(data.instances || []);
      setLastUpdated(new Date());
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchInstances(region);
    const id = setInterval(() => fetchInstances(region), 10000);
    return () => clearInterval(id);
  }, [region]);

  const action = async (id, verb) => {
    if (verb === "terminate" && !confirm("Terminate is permanent. This will destroy the instance and its root volume. Continue?")) return;
    await fetch(`${API}/api/instances/${id}/${verb}?region=${region}`, { method: "POST" });
    fetchInstances(region);
  };

  const counts = instances.reduce(
    (acc, i) => ({ ...acc, [i.state]: (acc[i.state] || 0) + 1 }),
    {}
  );

  const timeAgo = lastUpdated ? Math.round((Date.now() - lastUpdated) / 1000) : 0;

  return (
    <div className="dashboard">
      <header>
        <div className="title-block">
          <h1>EC2 Instances</h1>
          <p className="subtitle">
            <span className="dot"></span>
            {lastUpdated ? `Live · updated ${timeAgo}s ago` : "Connecting..."}
          </p>
        </div>
        <div className="actions">
          <select
            className="region-select"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          >
            {regions.length === 0 && <option value={region}>{regionLabel(region)}</option>}
            {regions.map((r) => (
              <option key={r} value={r}>{regionLabel(r)}</option>
            ))}
          </select>
          <button onClick={() => fetchInstances(region)}>Refresh</button>
          <button className="primary" onClick={() => setShowLaunch(true)}>Launch instance</button>
        </div>
      </header>

      <div className="stats">
        <div className="stat">
          <div className="stat-label">Total</div>
          <div className="stat-value">{instances.length}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Running</div>
          <div className="stat-value success">{counts.running || 0}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Stopped</div>
          <div className="stat-value">{counts.stopped || 0}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Pending</div>
          <div className="stat-value warning">{counts.pending || 0}</div>
        </div>
      </div>

      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Instance ID</th>
              <th>State</th>
              <th>Type</th>
              <th>Public IP</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {instances.map((i) => (
              <tr key={i.id}>
                <td>{i.name || <span style={{ color: "var(--text-muted)" }}>&mdash;</span>}</td>
                <td className="mono">{i.id}</td>
                <td><StateBadge state={i.state} /></td>
                <td>{i.type}</td>
                <td className="mono">{i.public_ip || <span style={{ color: "var(--text-muted)" }}>&mdash;</span>}</td>
                <td>
                  <div className="action-cell">
                    {i.state === "stopped" && <button className="sm" onClick={() => action(i.id, "start")}>Start</button>}
                    {i.state === "running" && <button className="sm" onClick={() => action(i.id, "stop")}>Stop</button>}
                    {i.state === "running" && <button className="sm" onClick={() => action(i.id, "reboot")}>Reboot</button>}
                    <button className="sm" onClick={() => setSelected(i)}>Details</button>
                    <button className="sm danger" onClick={() => action(i.id, "terminate")}>Terminate</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {loading && instances.length === 0 && <div className="loading">Loading instances...</div>}
        {!loading && instances.length === 0 && (
          <div className="empty">
            <h3>No instances in this region</h3>
            <p>Try switching regions or launch a new instance to get started.</p>
          </div>
        )}
      </div>

      {selected && <DetailsPanel instance={selected} onClose={() => setSelected(null)} />}
      {showLaunch && <LaunchModal region={region} onClose={() => setShowLaunch(false)} onLaunched={() => { setShowLaunch(false); fetchInstances(region); }} />}
    </div>
  );
}

const StateBadge = ({ state }) => (
  <span className={`badge ${state}`}>{state}</span>
);

const DetailsPanel = ({ instance, onClose }) => (
  <div className="drawer">
    <div className="drawer-header">
      <h2>{instance.name || instance.id}</h2>
      <button onClick={onClose}>Close</button>
    </div>
    <dl>
      <dt>Instance ID</dt><dd className="mono">{instance.id}</dd>
      <dt>State</dt><dd><StateBadge state={instance.state} /></dd>
      <dt>Type</dt><dd>{instance.type}</dd>
      <dt>Availability Zone</dt><dd>{instance.az}</dd>
      <dt>AMI</dt><dd className="mono">{instance.ami}</dd>
      <dt>VPC</dt><dd className="mono">{instance.vpc_id || "—"}</dd>
      <dt>Subnet</dt><dd className="mono">{instance.subnet_id || "—"}</dd>
      <dt>Private IP</dt><dd className="mono">{instance.private_ip || "—"}</dd>
      <dt>Public IP</dt><dd className="mono">{instance.public_ip || "—"}</dd>
      <dt>Launched</dt><dd>{new Date(instance.launch_time).toLocaleString()}</dd>
      <dt>Security groups</dt>
      <dd>
        {instance.security_groups.map((sg) => (
          <div key={sg.id} style={{ marginBottom: 4 }}>
            {sg.name} <span className="mono" style={{ color: "var(--text-muted)" }}>({sg.id})</span>
          </div>
        ))}
      </dd>
    </dl>
  </div>
);

function LaunchModal({ region, onClose, onLaunched }) {
  const [amis, setAmis] = useState([]);
  const [keyPairs, setKeyPairs] = useState([]);
  const [subnets, setSubnets] = useState([]);
  const [securityGroups, setSecurityGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({
    name: "",
    ami_id: "",
    instance_type: "t3.micro",
    key_name: "",
    security_group_id: "",
    subnet_id: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      fetch(`${API}/api/amis/common?region=${region}`).then((r) => r.json()),
      fetch(`${API}/api/key-pairs?region=${region}`).then((r) => r.json()),
      fetch(`${API}/api/subnets?region=${region}`).then((r) => r.json()),
      fetch(`${API}/api/security-groups?region=${region}`).then((r) => r.json()),
    ])
      .then(([a, k, s, sg]) => {
        setAmis(a.amis || []);
        setKeyPairs(k.key_pairs || []);
        setSubnets(s.subnets || []);
        setSecurityGroups(sg.security_groups || []);
        setForm((f) => ({
          ...f,
          ami_id: a.amis?.[0]?.id || "",
          key_name: k.key_pairs?.[0]?.name || "",
          subnet_id: s.subnets?.[0]?.id || "",
          security_group_id: sg.security_groups?.[0]?.id || "",
        }));
        setLoading(false);
      })
      .catch((e) => {
        setError("Failed to load launch options: " + e.message);
        setLoading(false);
      });
  }, [region]);

  const update = (k, v) => setForm({ ...form, [k]: v });

  const submit = async () => {
    setError("");
    if (!form.name || !form.ami_id || !form.key_name || !form.subnet_id || !form.security_group_id) {
      setError("All fields are required.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API}/api/instances/launch?region=${region}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Launch failed.");
        setSubmitting(false);
        return;
      }
      onLaunched();
    } catch (e) {
      setError(e.message);
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h2>Launch new instance</h2>
          <button onClick={onClose}>Close</button>
        </div>

        <p style={{ color: "var(--text-secondary)", fontSize: 13, marginBottom: 16 }}>
          Launching in <strong style={{ color: "var(--text)" }}>{region}</strong>
        </p>

        {loading ? (
          <div className="loading">Loading options...</div>
        ) : (
          <div className="form">
            <label>Name
              <input value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="e.g. web-server-01" />
            </label>

            <label>AMI
              <select value={form.ami_id} onChange={(e) => update("ami_id", e.target.value)}>
                {amis.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>

            <label>Instance type
              <select value={form.instance_type} onChange={(e) => update("instance_type", e.target.value)}>
                {COMMON_INSTANCE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>

            <label>Key pair
              <select value={form.key_name} onChange={(e) => update("key_name", e.target.value)}>
                {keyPairs.map((k) => <option key={k.name} value={k.name}>{k.name}</option>)}
              </select>
            </label>

            <label>Subnet
              <select value={form.subnet_id} onChange={(e) => update("subnet_id", e.target.value)}>
                {subnets.map((s) => <option key={s.id} value={s.id}>{s.id} ({s.az}, {s.cidr})</option>)}
              </select>
            </label>

            <label>Security group
              <select value={form.security_group_id} onChange={(e) => update("security_group_id", e.target.value)}>
                {securityGroups.map((sg) => <option key={sg.id} value={sg.id}>{sg.name} ({sg.id})</option>)}
              </select>
            </label>

            {error && <p className="error">{error}</p>}

            <div className="form-actions">
              <button onClick={onClose} disabled={submitting}>Cancel</button>
              <button className="primary" onClick={submit} disabled={submitting}>
                {submitting ? "Launching..." : "Launch instance"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
