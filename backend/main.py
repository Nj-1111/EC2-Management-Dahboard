from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import boto3
from botocore.exceptions import ClientError

app = FastAPI(title="EC2 Dashboard API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DEFAULT_REGION = "ap-south-1"

# Cache clients per region so we don't recreate them constantly
_ec2_clients = {}

def get_ec2(region: str):
    if region not in _ec2_clients:
        _ec2_clients[region] = boto3.client("ec2", region_name=region)
    return _ec2_clients[region]


@app.get("/api/regions")
def list_regions():
    """Return all AWS regions that support EC2."""
    try:
        ec2 = get_ec2(DEFAULT_REGION)
        res = ec2.describe_regions()
        regions = sorted([r["RegionName"] for r in res["Regions"]])
        return {"regions": regions, "default": DEFAULT_REGION}
    except ClientError as e:
        raise HTTPException(status_code=500, detail=str(e))


def format_instance(inst):
    name = next((t["Value"] for t in inst.get("Tags", []) if t["Key"] == "Name"), "")
    return {
        "id": inst["InstanceId"],
        "name": name,
        "state": inst["State"]["Name"],
        "type": inst["InstanceType"],
        "public_ip": inst.get("PublicIpAddress"),
        "private_ip": inst.get("PrivateIpAddress"),
        "az": inst["Placement"]["AvailabilityZone"],
        "launch_time": inst["LaunchTime"].isoformat(),
        "ami": inst["ImageId"],
        "vpc_id": inst.get("VpcId"),
        "subnet_id": inst.get("SubnetId"),
        "security_groups": [
            {"id": sg["GroupId"], "name": sg["GroupName"]}
            for sg in inst.get("SecurityGroups", [])
        ],
        "tags": {t["Key"]: t["Value"] for t in inst.get("Tags", [])},
    }


@app.get("/api/instances")
def list_instances(region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.describe_instances()
        instances = [
            format_instance(inst)
            for r in res["Reservations"]
            for inst in r["Instances"]
        ]
        return {"instances": instances, "region": region}
    except ClientError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/instances/{instance_id}")
def get_instance(instance_id: str, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.describe_instances(InstanceIds=[instance_id])
        inst = res["Reservations"][0]["Instances"][0]
        return format_instance(inst)
    except (ClientError, IndexError) as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.get("/api/security-groups/{sg_id}")
def get_security_group(sg_id: str, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.describe_security_groups(GroupIds=[sg_id])
        sg = res["SecurityGroups"][0]
        return {
            "id": sg["GroupId"],
            "name": sg["GroupName"],
            "description": sg["Description"],
            "vpc_id": sg.get("VpcId"),
            "inbound": sg.get("IpPermissions", []),
            "outbound": sg.get("IpPermissionsEgress", []),
        }
    except ClientError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/api/instances/{instance_id}/start")
def start_instance(instance_id: str, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.start_instances(InstanceIds=[instance_id])
        return {"status": "ok", "state": res["StartingInstances"][0]["CurrentState"]["Name"]}
    except ClientError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/instances/{instance_id}/stop")
def stop_instance(instance_id: str, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.stop_instances(InstanceIds=[instance_id])
        return {"status": "ok", "state": res["StoppingInstances"][0]["CurrentState"]["Name"]}
    except ClientError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/instances/{instance_id}/reboot")
def reboot_instance(instance_id: str, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        ec2.reboot_instances(InstanceIds=[instance_id])
        return {"status": "ok"}
    except ClientError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/instances/{instance_id}/terminate")
def terminate_instance(instance_id: str, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.terminate_instances(InstanceIds=[instance_id])
        return {"status": "ok", "state": res["TerminatingInstances"][0]["CurrentState"]["Name"]}
    except ClientError as e:
        raise HTTPException(status_code=400, detail=str(e))


class InstanceTypeUpdate(BaseModel):
    instance_type: str


@app.patch("/api/instances/{instance_id}/type")
def modify_instance_type(instance_id: str, body: InstanceTypeUpdate, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        ec2.modify_instance_attribute(
            InstanceId=instance_id,
            InstanceType={"Value": body.instance_type},
        )
        return {"status": "ok"}
    except ClientError as e:
        raise HTTPException(status_code=400, detail=str(e))


# ---- Launch instance support ----

@app.get("/api/key-pairs")
def list_key_pairs(region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.describe_key_pairs()
        return {"key_pairs": [{"name": kp["KeyName"]} for kp in res["KeyPairs"]]}
    except ClientError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/subnets")
def list_subnets(region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.describe_subnets()
        return {
            "subnets": [
                {
                    "id": s["SubnetId"],
                    "az": s["AvailabilityZone"],
                    "vpc_id": s["VpcId"],
                    "cidr": s["CidrBlock"],
                }
                for s in res["Subnets"]
            ]
        }
    except ClientError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/security-groups")
def list_security_groups(region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.describe_security_groups()
        return {
            "security_groups": [
                {"id": sg["GroupId"], "name": sg["GroupName"], "vpc_id": sg.get("VpcId")}
                for sg in res["SecurityGroups"]
            ]
        }
    except ClientError as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/amis/common")
def list_common_amis(region: str = Query(default=DEFAULT_REGION)):
    filters = [
        {"Name": "name", "Values": ["al2023-ami-2023*-x86_64", "ubuntu/images/hvm-ssd*/ubuntu-jammy-22.04-amd64-server-*"]},
        {"Name": "state", "Values": ["available"]},
    ]
    try:
        ec2 = get_ec2(region)
        res = ec2.describe_images(Owners=["amazon", "099720109477"], Filters=filters)
        images = sorted(res["Images"], key=lambda x: x["CreationDate"], reverse=True)[:10]
        return {
            "amis": [
                {"id": img["ImageId"], "name": img["Name"], "description": img.get("Description", "")}
                for img in images
            ]
        }
    except ClientError as e:
        raise HTTPException(status_code=500, detail=str(e))


class LaunchRequest(BaseModel):
    name: str
    ami_id: str
    instance_type: str
    key_name: str
    security_group_id: str
    subnet_id: str


@app.post("/api/instances/launch")
def launch_instance(body: LaunchRequest, region: str = Query(default=DEFAULT_REGION)):
    try:
        ec2 = get_ec2(region)
        res = ec2.run_instances(
            ImageId=body.ami_id,
            InstanceType=body.instance_type,
            KeyName=body.key_name,
            SecurityGroupIds=[body.security_group_id],
            SubnetId=body.subnet_id,
            MinCount=1,
            MaxCount=1,
            TagSpecifications=[
                {
                    "ResourceType": "instance",
                    "Tags": [{"Key": "Name", "Value": body.name}],
                }
            ],
        )
        instance_id = res["Instances"][0]["InstanceId"]
        return {"status": "ok", "instance_id": instance_id}
    except ClientError as e:
        raise HTTPException(status_code=400, detail=str(e))
