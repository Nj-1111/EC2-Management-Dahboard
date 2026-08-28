# EC2 Management Dashboard — Deployment Guide

A self-hosted, Dockerized dashboard to view and manage AWS EC2 instances (start/stop/reboot/terminate/launch), security groups, and Elastic IPs, region by region.

This guide walks through deploying this project on a **brand new EC2 instance from scratch**. Follow every step in order.

---

## Prerequisites

- An AWS account with permission to create IAM roles and EC2 instances
- A GitHub account with this repo already pushed
- An SSH key pair (`.pem` file) for connecting to EC2

---

## Step 1 — Create the IAM Role (do this once, reused across instances)

The dashboard needs AWS permissions to manage EC2 resources. Instead of hardcoding credentials, we attach an IAM Role to the EC2 instance itself.

1. AWS Console → **IAM** → **Roles** → **Create role**
2. Trusted entity type: **AWS service**
3. Use case: **EC2** → **Next**
4. Skip attaching a managed policy for now → **Next**
5. Role name: `dashboard-ec2-role` → **Create role**

### Attach the permission policy

1. Open the role you just created → **Permissions** tab → **Add permissions** → **Create inline policy**
2. Switch to the **JSON** tab, paste:

```json
{
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Action": [
                "ec2:DescribeInstances",
                "ec2:DescribeInstanceStatus",
                "ec2:DescribeSecurityGroups",
                "ec2:DescribeInstanceTypes",
                "ec2:DescribeImages",
                "ec2:DescribeKeyPairs",
                "ec2:DescribeSubnets",
                "ec2:DescribeRegions",
                "ec2:DescribeVpcs",
                "ec2:DescribeAddresses",
                "ec2:StartInstances",
                "ec2:StopInstances",
                "ec2:RebootInstances",
                "ec2:TerminateInstances",
                "ec2:ModifyInstanceAttribute",
                "ec2:RunInstances",
                "ec2:CreateTags",
                "ec2:AuthorizeSecurityGroupIngress",
                "ec2:AuthorizeSecurityGroupEgress",
                "ec2:RevokeSecurityGroupIngress",
                "ec2:RevokeSecurityGroupEgress",
                "ec2:CreateSecurityGroup",
                "ec2:AllocateAddress",
                "ec2:AssociateAddress",
                "ec2:DisassociateAddress",
                "ec2:ReleaseAddress"
            ],
            "Resource": "*"
        }
    ]
}
```

3. **Next** → name it `ec2-dashboard-permissions` → **Create policy**

---

## Step 2 — Launch the EC2 Instance

1. AWS Console → **EC2** → **Instances** → **Launch instance**
2. Name: e.g. `dashboard-server`
3. AMI: **Amazon Linux 2023**
4. Instance type: `t3.micro` (free-tier eligible)
5. Key pair: select an existing `.pem` key, or create a new one and download it
6. Network settings → **Edit**:
   - Allow SSH (port 22) from **My IP**
   - Allow HTTP (port 80) from **Anywhere (0.0.0.0/0)**
7. **Advanced details** → **IAM instance profile** → select `dashboard-ec2-role`
   *(If you forget this step, you can attach it after launch — see Step 3.)*
8. **Launch instance**

Wait ~1 minute for the instance to enter the `running` state. Note its **Public IPv4 address**.

---

## Step 3 — Attach the IAM Role (if not done at launch)

1. EC2 → **Instances** → select your instance
2. **Actions** → **Security** → **Modify IAM role**
3. Select `dashboard-ec2-role` → **Update IAM role**

---

## Step 4 — Secure Your SSH Key

On your **local machine** (laptop), move the downloaded `.pem` file into `~/.ssh/` and lock down its permissions:

```bash
mkdir -p ~/.ssh
cp /path/to/your-key.pem ~/.ssh/your-key.pem
chmod 400 ~/.ssh/your-key.pem
```

> **Note:** `chmod` only works on native Linux filesystems (ext4). If your key is on a mounted NTFS/exFAT drive (e.g. `/mnt/...` in WSL or dual-boot), `chmod` will silently fail. Always keep your `.pem` file inside your Linux home directory (`~/.ssh/`).

---

## Step 5 — Connect via SSH

```bash
ssh -i ~/.ssh/your-key.pem ec2-user@<EC2-PUBLIC-IP>
```

Type `yes` if prompted to confirm the host fingerprint.

---

## Step 6 — Install Git

```bash
sudo dnf install -y git
git --version
```

---

## Step 7 — Clone the Repository

```bash
cd ~
git clone https://github.com/<your-username>/<your-repo-name>.git
cd <your-repo-name>
```

---

## Step 8 — Install Docker

```bash
sudo dnf install -y docker
sudo systemctl enable docker
sudo systemctl start docker
sudo usermod -aG docker ec2-user
```

**Log out and reconnect** so the group change takes effect:

```bash
exit
```

```bash
ssh -i ~/.ssh/your-key.pem ec2-user@<EC2-PUBLIC-IP>
```

Verify:

```bash
docker ps
```

Should return an empty table with no permission errors.

---

## Step 9 — Install Docker Compose and Buildx Plugins

```bash
mkdir -p ~/.docker/cli-plugins

# Docker Compose
curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o ~/.docker/cli-plugins/docker-compose
chmod +x ~/.docker/cli-plugins/docker-compose

# Docker Buildx
VERSION=$(curl -s https://api.github.com/repos/docker/buildx/releases/latest | grep '"tag_name"' | cut -d '"' -f4)
curl -SL "https://github.com/docker/buildx/releases/download/${VERSION}/buildx-${VERSION}.linux-amd64" \
  -o ~/.docker/cli-plugins/docker-buildx
chmod +x ~/.docker/cli-plugins/docker-buildx
```

Verify both:

```bash
docker compose version
docker buildx version
```

Both must print a version number with no errors before continuing.

---

## Step 10 — Build and Start the Containers

From inside the cloned repo folder:

```bash
cd ~/<your-repo-name>
docker compose up --build -d
```

This will:
1. Pull the `node:20-alpine` and `python:3.11-slim` / `nginx:alpine` base images
2. Build the React frontend from source (multi-stage build — no manual `npm install` needed)
3. Build the FastAPI backend
4. Start both containers, linked over an internal Docker network

First build takes 1–3 minutes.

---

## Step 11 — Verify the Containers Are Running

```bash
docker ps
```

Expected output: two containers, both `Up` —
- `dashboard-backend` (internal, no public port)
- `dashboard-frontend` (port `0.0.0.0:80->80/tcp`)

---

## Step 12 — Verify the Backend Can Reach AWS

```bash
curl "http://localhost/api/instances?region=ap-south-1"
```

-  **Returns JSON with an `instances` array** → IAM role is working correctly, proceed to Step 13.
-  **Returns `Internal Server Error`** → check logs:

  ```bash
  docker logs dashboard-backend
  ```

  If you see `botocore.exceptions.NoCredentialsError`, the IAM role isn't attached — go back to **Step 3**, then:

  ```bash
  docker restart dashboard-backend
  ```

  Re-test the curl command above.

---

## Step 13 — Confirm the Security Group Allows Port 80

1. EC2 → **Instances** → select your instance → **Security** tab
2. Click the security group name → **Inbound rules**
3. Confirm a rule exists: **Type: HTTP, Port: 80, Source: 0.0.0.0/0** (or your IP)
4. If missing: **Edit inbound rules** → **Add rule** → HTTP, port 80 → **Save rules**

---

## Step 14 — Open the Dashboard

In your browser:

```
http://<EC2-PUBLIC-IP>
```

You should see the dashboard load, region dropdown populate, and your EC2 instances (in the selected region) appear in the table.

---

## Restarting / Updating the Website on This Instance

### Pull latest code and rebuild

```bash
cd ~/<your-repo-name>
git pull
docker compose up --build -d
```

### Restart without rebuilding (e.g. after an EC2 reboot)

```bash
cd ~/<your-repo-name>
docker compose up -d
```

### Stop everything

```bash
docker compose down
```

### View live logs

```bash
docker logs -f dashboard-backend
docker logs -f dashboard-frontend
```

---

## Quick Reference — Common Commands

| Task | Command |
|---|---|
| Connect via SSH | `ssh -i ~/.ssh/your-key.pem ec2-user@<IP>` |
| Check running containers | `docker ps` |
| View backend logs | `docker logs dashboard-backend` |
| View frontend logs | `docker logs dashboard-frontend` |
| Rebuild after code change | `docker compose up --build -d` |
| Restart without rebuild | `docker compose up -d` |
| Stop all containers | `docker compose down` |
| Test backend locally | `curl http://localhost/api/instances?region=ap-south-1` |
| Check IAM role attached | `curl http://169.254.169.254/latest/meta-data/iam/security-credentials/` |

---

## Deploying to a Second/Additional EC2 Instance

To run this same dashboard on a completely new EC2 instance, repeat **Steps 2–14** above. The IAM role from Step 1 can be reused — no need to recreate it, just attach it to the new instance in Step 3.

---

## Troubleshooting Checklist

| Symptom | Likely Cause | Fix |
|---|---|---|
| `curl: Failed to connect` | Security group blocking port 80 | Step 13 |
| `NoCredentialsError` in logs | IAM role not attached | Step 3, then `docker restart dashboard-backend` |
| `UnauthorizedOperation` in logs | IAM role attached but missing a permission | Add the missing action to the policy in Step 1 |
| `docker: permission denied` | User not in `docker` group yet, or session not refreshed | `sudo usermod -aG docker ec2-user`, then log out and back in |
| `compose build requires buildx` | Buildx plugin missing or outdated | Step 9 |
| Frontend build fails, `dist not found` | Old single-stage Dockerfile without React source | Ensure `frontend/` contains `src/`, `package.json`, and the multi-stage Dockerfile |
| Dashboard loads but shows "Connecting..." forever | Backend crashing — check `docker logs dashboard-backend` | See NoCredentialsError / UnauthorizedOperation rows above |
