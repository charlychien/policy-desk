# Policy Desk: Azure Policy version management on a private network

**English** | [繁體中文](README.zh-TW.md)

Node.js + Express, hosted on Azure App Service (Linux) and installed with `azd`. The UI is available in English (default) and Traditional Chinese. It only issues GET requests against Azure Policy.

- **Private network only:** Private Endpoint, `publicNetworkAccess: Disabled`. This is the default after deployment; to open the site or upload code quickly from an admin machine without VPN, you must [allow specific public IPs](#allowing-specific-public-ips-optional).
- **No manual collection:** the app reads through ARM with its system-assigned managed identity, at startup and every 6 hours. A new version is saved only when the content changes.
- **Assigned people only:** App Service authentication (Microsoft Entra ID) identifies the user, and **Azure RBAC roles** on the web app decide whether they get in. No client secret (the managed identity is used as a federated credential).
- **AI explanations on demand:** the same `azd` template creates a dedicated Azure OpenAI resource, a model deployment and a Private Endpoint. Public network access and key authentication are disabled on the model resource.

> Manage people under **Access control (IAM)** on the web app, not under Enterprise applications.

## The interface

The menu is on the left; language and light/dark mode switches are at the top right. The screenshots use **local sample data**: subscription names, IDs and policies are fictional.

| Page | What it is for |
|---|---|
| [Overview](#overview) | Current counts, policy dashboard, latest changes |
| [Policies](#policies) | Search and filter the policies of each subscription |
| [Changes](#changes) | What changed between two captures |
| [Risks](#risks) | Deprecated or unreadable definitions, expiring exemptions |
| [History](#history) | All snapshots and JSON export |
| [Reviews](#reviews) | Owners, review status and audit log |
| [Manual capture](#manual-capture) | Capture a specific scope now (Admin) |
| [Settings](#settings-page) | Capture interval and captured scopes |

The Help page in the app explains how to read the data and its limits.

### Overview

The dashboard charts assignments by subscription, effect, official category, assignment level, enforcement mode and review status. Click any item to cross-filter the other charts. An assignment count trend, a detail table and the latest changes follow.

![Overview and policy dashboard](docs/screenshots/en/overview.png)

Dark mode:

![Overview in dark mode](docs/screenshots/overview-dark-en.png)

### Policies

Pick a snapshot and a type (Assignments, Definitions, Initiatives, Exemptions), then search or use the advanced filters. "View / review" shows the raw JSON and records a review.

![Policies](docs/screenshots/en/inventory.png)

### Changes

By default, compares two capture times across all subscriptions and lists added, modified and no-longer-seen items. You can also compare a single scope, and export the differences as JSON.

![Compare versions](docs/screenshots/en/compare.png)

### Risks

Lists definitions that official metadata marks as deprecated, definitions that cannot be read, and exemptions that have expired or expire within 30 days.

![Risks](docs/screenshots/en/lifecycle.png)

### History

A version is saved whenever the content changes, with a SHA-256. Download one version or the whole workspace as JSON.

![History](docs/screenshots/en/history.png)

### Reviews

Shows who owns each policy, its status, due date and the subscriptions it applies to, followed by the audit log.

![Reviews](docs/screenshots/en/audit.png)

### Manual capture

Captures run on a schedule; use this page only to get the latest settings immediately or to save a version of a specific scope. Visible to Admins only.

![Manual capture](docs/screenshots/en/manual.png)

### Settings page

Set the automatic capture interval (1–168 hours) and see the next capture time and the status of each subscription. Changing it requires Admin. (The sample screenshot has no schedule running, so the next capture reads "Not scheduled yet".)

![Settings](docs/screenshots/en/settings.png)

## Prerequisites

- Tools: Azure Developer CLI (`azd`), Azure CLI, Node.js 22.13 or later. On Windows:

  ```powershell
  winget install Microsoft.Azd
  winget install Microsoft.AzureCLI
  winget install OpenJS.NodeJS.LTS
  ```

- The deployer can create resources, custom roles and role assignments in the subscription (for example Owner, or Contributor plus User Access Administrator), and can create an app registration in Entra.
- The target region has App Service B1 quota (otherwise change region or set `APP_SERVICE_SKU`).
- The target region and subscription have availability and quota for the chosen model and deployment type. The model, Private Endpoints and other resources cost extra. The defaults are `gpt-5.4-mini` with `DataZoneStandard` in Korea Central; check model version, region and data processing requirements before use.
- The app and model resources share a region by default, but `DataZoneStandard` prompts and responses may be processed elsewhere in the Asia Pacific data zone, so inference is not guaranteed to stay in Korea. The Private Endpoint protects the connection from the app to the model endpoint; it does not change where data is processed. If you must restrict the processing geography, check the available regional SKUs and their cost first.
- **`azd deploy` must run on a machine that reaches the app through its private IP** (VPN, ExpressRoute, or a jumpbox or self-hosted agent in the VNet), because the deployment (SCM) endpoint is private too. `azd provision` has no such restriction. From an ordinary office or home computer, see [Deploying from outside the VNet](#deploying-from-outside-the-vnet-optional).

## Deploy with azd

Run every command in the project folder (the one containing `azure.yaml`).

### 1. Sign in

```powershell
azd auth login --tenant-id <tenant-id>
az login --tenant <tenant-id>
az account set --subscription <subscription-id>
```

### 2. Create the azd environment

```powershell
azd env new policy-desk
azd env set AZURE_SUBSCRIPTION_ID <subscription-id>
azd env set AZURE_LOCATION koreacentral
```

The resource group is named `rg-<environment-name>`.

### 3. Optional settings

The deployment works without them. See [Configuration](#configuration-azd-env-set) for the full list.

```powershell
# If the default model SKU is not available in your region, choose another one that meets your data residency rules:
# azd env set AZURE_OPENAI_LOCATION "<model-region>"

# Recommended: use a VNet your users can already reach (full resource IDs of subnets and private DNS zones)
azd env set EXISTING_PRIVATE_ENDPOINT_SUBNET_ID "/subscriptions/.../subnets/snet-pe"
azd env set EXISTING_INTEGRATION_SUBNET_ID "/subscriptions/.../subnets/snet-app-integration"
azd env set EXISTING_PRIVATE_DNS_ZONE_ID "/subscriptions/.../privateDnsZones/privatelink.azurewebsites.net"
azd env set EXISTING_OPENAI_DNS_ZONE_ID "/subscriptions/.../privateDnsZones/privatelink.openai.azure.com"

# Object IDs of users or groups, comma separated (the deployer gets Admin automatically)
azd env set READER_PRINCIPAL_IDS "<object-id>,<object-id>"
```

Without an existing subnet, the template creates a **new, isolated VNet**; you must connect your deployment machine and users to it with peering or VPN.
With an existing Private Endpoint subnet you must also give a **different** App Service integration subnet in the same VNet, suitable for App Service integration and delegated to `Microsoft.Web/serverFarms`. With existing DNS zones, have your network administrator confirm that the zones are linked to the app's VNet and that custom DNS resolves them.

### 4. Deploy

On a machine that reaches the private network, one command creates the resources (provision) and uploads the code (deploy):

```powershell
azd up
```

If you run `azd up` from outside the VNet, the resources are created but the upload fails with `403 Ip Forbidden`; use the steps in the next section.

### 5. Check the result

```powershell
azd env get-value WEB_APP_URL
```

Open the URL from the private network and sign in. The deployer is an Admin. A capture runs right after startup, and the page refreshes every 10 seconds until it finishes. For other users, see [Access](#access-azure-rbac).

### 6. Later updates

| Situation | Command |
|---|---|
| Code changes only | `azd deploy` |
| `azd env` settings or `infra\` changed | Review with `azd provision --preview`, then run `azd provision` |
| Both | `azd up` |

- `azd provision` overwrites the app settings with what the template declares and sets public network access back to Disabled. Re-check anything you changed by hand in the portal.
- `azd env` settings are stored locally in `.azure\`. On another computer, set them again before deploying, or the defaults apply (for example, `POLICY_SCOPES` falls back to the current subscription only).

### Rebuilding the environment

If you delete and recreate it, or use a new environment name or region, the web app gets a **new managed identity**:

- Re-grant any roles you assigned by hand (management group or tenant scope).
- Re-assign the Reader and Admin roles to users on the web app.
- Snapshots and review notes live in the old app. Before deleting it, use History → "Export whole workspace (JSON)".

## Deploying from outside the VNet (optional)

`scripts/scm-access.mjs` temporarily enables public network access during a deployment and allows only your IP on the deployment (SCM) endpoint. The main site stays blocked by its default `Deny`. **If the main site has any other Allow rule, those IPs can reach the sign-in page while access is open**, so check first. It is **not an azd hook**; run it manually.

```powershell
az login
$env:ALLOW_TEMPORARY_SCM_ACCESS = "true"
# $env:DEPLOYER_IP = "203.0.113.10"   # looked up via api.ipify.org when unset
azd provision
foreach ($n in 'AZURE_SUBSCRIPTION_ID','AZURE_RESOURCE_GROUP','WEB_APP_NAME') { Set-Item "env:$n" (azd env get-value $n) }
node scripts/scm-access.mjs open
azd deploy
node scripts/scm-access.mjs close   # run this even if the deployment fails
```

Afterwards, confirm in the portal that public network access is Disabled. For later code-only updates, skip `azd provision`.

## Allowing specific public IPs (optional)

Use this when an administrator needs quick access, or access must be limited to a fixed IP such as the office. You need **both** public network access enabled and an IP allow rule. It adds a public entry point to the site, so turn it off when you do not need it.

| Task | Public IP rule needed? |
|---|---|
| `azd provision`, changing settings in the portal, `az` management commands | No (they go through Azure Resource Manager) |
| Opening the site from the internet | Yes, a rule on the site |
| Running `azd deploy` from the internet | Yes, a rule on the deployment (SCM) endpoint |

Add the rules first, then enable public network access:

```powershell
$rg  = azd env get-value AZURE_RESOURCE_GROUP
$app = azd env get-value WEB_APP_NAME
$ip  = "203.0.113.10/32"   # replace with your public IP

# Site
az webapp config access-restriction add -g $rg -n $app --rule-name admin-ip --action Allow --ip-address $ip --priority 200
# Deployment endpoint (only if you run azd deploy from this IP)
az webapp config access-restriction add -g $rg -n $app --scm-site true --rule-name admin-ip --action Allow --ip-address $ip --priority 200

az webapp update -g $rg -n $app --set publicNetworkAccess=Enabled

# Check that only the Allow rules you expect exist
az webapp config access-restriction show -g $rg -n $app
```

To close it again:

```powershell
az webapp update -g $rg -n $app --set publicNetworkAccess=Disabled
az webapp config access-restriction remove -g $rg -n $app --rule-name admin-ip
az webapp config access-restriction remove -g $rg -n $app --scm-site true --rule-name admin-ip
```

- IP rules apply to the public entry point only; connections through the Private Endpoint are not affected.
- With an IP allowed, users still need Microsoft Entra sign-in and a Policy Desk role.
- This is a Linux app, so changing `publicNetworkAccess` restarts it.
- Both `azd provision` and `scm-access.mjs close` set public network access back to Disabled; enable it again when needed and check that your rules are still there.
- Your public IP changes with your network; check it first if you cannot connect.

Official documentation: [App Service access restrictions](https://learn.microsoft.com/en-us/azure/app-service/overview-access-restrictions), [App Service private endpoint](https://learn.microsoft.com/en-us/azure/app-service/overview-private-endpoint), [control plane and data plane](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/control-plane-and-data-plane).

## Troubleshooting a deployment

| Symptom | Cause and fix |
|---|---|
| `azd deploy` returns `403 Ip Forbidden` | Your IP cannot reach the deployment endpoint. Run from the private network, or follow [Deploying from outside the VNet](#deploying-from-outside-the-vnet-optional). |
| `Authorization_RequestDenied` | You may not create app registrations; see [below](#when-you-cannot-create-app-registrations). |
| Model deployment fails (quota or region) | Adjust `AZURE_OPENAI_LOCATION`, `AZURE_OPENAI_DEPLOYMENT_SKU` or `AZURE_OPENAI_CAPACITY` and rerun `azd provision`. |
| Not enough App Service quota | Change `AZURE_LOCATION` or set `APP_SERVICE_SKU`. |
| Only one subscription appears | By default only the deployment subscription is captured; see [Covering all subscriptions](#covering-all-subscriptions-in-the-tenant). |
| 403 after signing in | The account has no Policy Desk role (subscription Owners included); see [Access](#access-azure-rbac). |
| The site does not open | You are not on the private network, or DNS for `privatelink.azurewebsites.net` does not resolve to the Private Endpoint. |

## Azure Policy read permission

The template creates the custom role `Policy Desk Policy Read (…)`, containing only read actions for Azure Policy objects and the subscription list, and assigns it to the web app's system-assigned identity on the **deployment subscription** (only when `POLICY_SCOPES` includes that subscription or one of its resource groups; a resource group scope also needs the subscription-level assignment to read definitions).

Other subscriptions or management groups need their own grant; get the identity with `azd env get-value WEB_APP_PRINCIPAL_ID`. Until granted, captures of that scope fail and retry every 5 minutes. A definition in a management group that is not in the subscription's list is marked as not accessible.

## Covering all subscriptions in the tenant

With `POLICY_SCOPES=all-subscriptions`, each scheduled capture lists every Enabled subscription in the same tenant that the web app identity can read (versions are named after the subscription), so new subscriptions need no redeployment. You may list other scopes as well, comma separated. Two steps:

1. Grant once on the **tenant root management group**. The template does not do this for you; you need permission to create roles and assignments there (a Global Administrator must first [elevate access](https://learn.microsoft.com/azure/role-based-access-control/elevate-access-global-admin)). Save the following as `tenant-role.json`, replacing `<tenant-id>`:

```json
{
  "Name": "Policy Desk Tenant Policy Read",
  "IsCustom": true,
  "Actions": [
    "Microsoft.Authorization/policyAssignments/read",
    "Microsoft.Authorization/policyDefinitions/read",
    "Microsoft.Authorization/policyDefinitions/versions/read",
    "Microsoft.Authorization/policySetDefinitions/read",
    "Microsoft.Authorization/policySetDefinitions/versions/read",
    "Microsoft.Authorization/policyExemptions/read",
    "Microsoft.Resources/subscriptions/read"
  ],
  "AssignableScopes": [ "/providers/Microsoft.Management/managementGroups/<tenant-id>" ]
}
```

```powershell
az role definition create --role-definition '@tenant-role.json'
az role assignment create --assignee-object-id (azd env get-value WEB_APP_PRINCIPAL_ID) --assignee-principal-type ServicePrincipal --role "Policy Desk Tenant Policy Read" --scope "/providers/Microsoft.Management/managementGroups/<tenant-id>"
```

2. Turn on discovery:

```powershell
azd env set POLICY_SCOPES all-subscriptions
azd provision
```

If you do not need the whole tenant, or cannot grant at the root, replace step 1 with the built-in `Reader` role on a management group; only subscriptions under it are captured. `Reader` can read all resources, so it is broader than the custom role above.

```powershell
az role assignment create --assignee-object-id (azd env get-value WEB_APP_PRINCIPAL_ID) --assignee-principal-type ServicePrincipal --role Reader --scope "/providers/Microsoft.Management/managementGroups/<management-group-id>"
```

Note:

- Anyone with the Policy Desk Reader role sees the policies of **all** captured subscriptions, even without Azure permissions on them.
- Every subscription's snapshot contains the full built-in definition list, so storage and capture time grow with the number of subscriptions; assess this before deploying. The first capture after a restart verifies each subscription's previous version one by one, and pages respond more slowly meanwhile.

## When you cannot create app registrations

A deployment failing with `Authorization_RequestDenied` means your account cannot create app registrations. Either:

1. Ask an administrator for the [Application Developer](https://learn.microsoft.com/entra/identity/role-based-access-control/permissions-reference#application-developer) role (or activate it with PIM), then run `azd provision`.
2. Run `azd env set CREATE_ENTRA_APP false` and deploy. There is then no sign-in and the site rejects every request (captures still run). Later, have an administrator create a single-tenant app registration: enable ID tokens, set the redirect URI `https://<app>.azurewebsites.net/.auth/login/aad/callback`, and add a federated credential (issuer `https://login.microsoftonline.com/<tenant>/v2.0`, subject from `azd env get-value AUTH_IDENTITY_PRINCIPAL_ID`, audience `api://AzureADTokenExchange`). Then run `azd env set EXISTING_ENTRA_APP_CLIENT_ID <client-id>` and `azd provision`.

## After deploying

Usually nothing. Sign-in only identifies the user, and users can consent on first sign-in. If your tenant **blocks user consent**, ask an administrator to open Enterprise applications → Policy Desk → Permissions → **Grant admin consent**. The app's client ID:

```powershell
azd env get-value ENTRA_APP_CLIENT_ID
```

## Access (Azure RBAC)

| Role (assigned on the web app) | Can do |
|---|---|
| `Policy Desk Reader (…)` | View, compare, export |
| `Policy Desk Admin (…)` | Also capture manually, write review notes, change the capture interval, run AI explanations |

In the Azure portal, open the web app → **Access control (IAM)** → Add role assignment, and assign users or groups. The deployer gets Admin automatically; `ADMIN_PRINCIPAL_IDS` and `READER_PRINCIPAL_IDS` assign roles at deployment time.

- The app uses its own managed identity to query the user's **effective** role assignments on the web app (including inherited and group ones). Only these two roles count: a subscription Owner without them is refused.
- Any account in the tenant can sign in; accounts without a role get 403. If the lookup fails, access is refused (503).
- Lookups are cached: removing an assignment takes up to about 5 minutes to apply; a new one is re-checked after about 30 seconds (plus Azure's own propagation time).
- Deny assignments are not evaluated. PIM "eligible" assignments count only after activation.
- Removing an ID from the environment variables does **not** delete the assignment; remove it in IAM.

## Configuration (`azd env set`)

| Variable | Default | Description |
|---|---|---|
| `POLICY_SCOPES` | Current subscription | Comma-separated subscription, resource group or management group scopes, or `all-subscriptions` |
| `CAPTURE_INTERVAL_HOURS` | `6` | 1–168. Only the default: once an interval is saved on the Settings page, that value wins (stored in `settings.json` in the data folder and kept across redeployments) |
| `APP_SERVICE_SKU` | `B1` | Must support Private Endpoint and Always On |
| `AZURE_LOCATION` | `koreacentral` | Region of the app and network resources |
| `ADMIN_PRINCIPAL_IDS` / `READER_PRINCIPAL_IDS` | Empty | Comma-separated object IDs of users or groups to assign at deployment |
| `CREATE_ENTRA_APP` | `true` | Set to `false` when the deployer cannot create app registrations |
| `EXISTING_ENTRA_APP_CLIENT_ID` | Empty | Client ID of an app registration an administrator created |
| `EXISTING_PRIVATE_ENDPOINT_SUBNET_ID` | Empty | Use an existing subnet |
| `EXISTING_INTEGRATION_SUBNET_ID` | Empty | Required with an existing PE subnet: a separate App Service integration subnet in the same VNet |
| `EXISTING_PRIVATE_DNS_ZONE_ID` | Empty | Use an existing `privatelink.azurewebsites.net` zone |
| `EXISTING_OPENAI_DNS_ZONE_ID` | Empty | Use an existing `privatelink.openai.azure.com` zone |
| `SKIP_PRIVATE_DNS` | `false` | Set to `true` when DNS records are managed centrally, for example by Azure Policy |
| `VNET_ADDRESS_PREFIX` / `PRIVATE_ENDPOINT_SUBNET_PREFIX` | `10.90.0.0/24` / `/27` | New VNet only |
| `INTEGRATION_SUBNET_PREFIX` | `10.90.0.32/27` | New VNet only; must not overlap other subnets |
| `AZURE_OPENAI_LOCATION` | Empty (same as `AZURE_LOCATION`) | Region of the new model resource; may differ from the app, the private endpoint stays in the VNet region. Check data processing location, SKU and quota |
| `AZURE_OPENAI_MODEL` / `AZURE_OPENAI_MODEL_VERSION` | `gpt-5.4-mini` / `2026-03-17` | Model and version; must support structured outputs |
| `AZURE_OPENAI_DEPLOYMENT` / `AZURE_OPENAI_DEPLOYMENT_SKU` / `AZURE_OPENAI_CAPACITY` | `policy-analysis` / `DataZoneStandard` / `10` | Deployment name, type and capacity; availability and billing depend on region and quota |

## Local development

Requires Node.js 22.13 or later. Reads with your current `az login` identity and binds only to `127.0.0.1`.

```powershell
npm ci
az login
$env:POLICY_SCOPES = "/subscriptions/<id>"
npm start   # http://localhost:4310
```

## Features

**Capture**

- Snapshots keep complete assignments (including parameters, notScopes, enforcementMode, overrides and identity), definitions, initiatives and readable exemptions.
- Subscription, resource group and management group scopes. For the first two you can include child assignments; inherited ones are always included. A management group lists only assignments at the group and above (ARM requires `$filter`, so child subscriptions are not included).
- A resource group's definition list is read from its subscription, so it may contain definitions the resource group does not use.
- Assignment and initiative references are followed to capture referenced definitions. All lists follow `nextLink` and remove duplicate IDs; 429 and 5xx get a limited number of retries, with a timeout per request.
- If the main assignment, definition or initiative list fails, no snapshot is saved. A 403 or 404 on exemptions or a referenced definition is saved as an explicit warning, and the missing data is not counted as added or removed.

**Comparison**

- "All subscriptions" (the default, also used for the latest changes on the overview) compares two capture times: each subscription against its own earlier version, a shared inherited change listed once. Objects no subscription had before are listed as added (first seen by this tool); unreadable subscriptions are listed as not seen. Use "Single scope" for manually captured scopes.
- Versions of the same tenant, scope and capture mode can be compared: added, not seen and modified, with JSON pointer paths and before/after values.
- Assignments and exemptions come first, and you can filter by object type. Changes to names or descriptions only (including definition or initiative parameter descriptions) are counted separately and collapsed; they are not counted as setting changes, but their values, individual explanation and export are kept. If a new name contains Korean and the baseline snapshot of the same object has a name without Korean, the list keeps the baseline name and shows the new one when expanded; nothing is translated otherwise. These labels describe captured differences only and do not prove behaviour is unchanged.
- The comparison overview counts added, modified and not-seen assignments, exemptions, initiatives and definitions over all setting differences, regardless of list filters. Assignments are grouped by official category, effect and enforcement mode; exemptions show category, related assignment category and expiry; initiatives and definitions are grouped by what changed (members, rules, parameters, governance metadata). The detail list shows the first 20 and says how many remain.
- Key order in JSON objects and ARM `systemData` differences are ignored; array order and the full raw data are kept.

**AI explanations**

- Admins can explain a single assignment, exemption, initiative or definition change on demand. The differences are computed by code; the model receives only that change and related settings, and never modifies Azure. In all-subscriptions mode one scope that has both snapshots is analysed and shown; related settings may differ between scopes, and a scope that appeared or disappeared without both snapshots cannot be analysed.
- Admins can also ask for an explanation of the structured comparison overview. It is not called when only names or descriptions differ. Each impact statement must cite the related category summary and does not prove effect or compliance.
- The overall analysis is one compact model call. On rate limiting it waits as the service suggests and retries a limited number of times. It runs in the background, one at a time per instance; results stay in memory for 30 minutes and are lost on restart.
- Explanations are produced in the UI language at the time of the request (English or Traditional Chinese); rerun after switching. Evidence and resource names stay in their original language.
- Model input includes applicable assignments, referenced definitions and initiatives, related exemptions and capture warnings. Unreadable references are marked, and input over 100 KB is refused rather than silently truncated. The model cannot establish the effective version, affected resources, enforcement or compliance.

**Risks, reviews and export**

- Deprecation comes only from `properties.metadata.deprecated`, never guessed from names. 404 "not found this time" and 403 "no access" are listed separately, with directly and indirectly (through initiatives) affected assignments.
- Reminders for expired and soon-to-expire (30 days) exemptions; owner, status, decision note, due date and an audit record of each change.
- Snapshots cannot be updated or deleted through the API, carry a SHA-256 integrity check and can have a note.
- Snapshots, differences and the whole workspace download as JSON for backup or your own Git process. **Nothing is committed or pushed automatically.**

**Interface**

- Policy list search (all words must match), type switch, server-side paging (30 per page) and JSON details.
- Advanced filters: official category, effect (current or default), allowed effects, control type, policy type, lifecycle, assignment status, initiative, resource provider, evaluation mode, enforcement mode, scope level, exemption category, expiry and review status (shown where relevant). Effect and assignment status are derived from definitions and assignment parameters, not live compliance evaluation.
- Policy dashboard with cross-filtering charts, an assignment count trend and a detail table. An assignment inherited by several subscriptions is counted once.
- Progress bar with elapsed seconds while loading, notifications on top, progress dialog for capture and export; responses are gzip compressed.
- One-click English/Traditional Chinese and light/dark switching, remembered in the browser (default English; theme follows the system). New UI text needs an English entry in `public/i18n.js`; a test checks for missing ones.
- With no real data the app shows empty states; it never seeds demo data.

## Data and backup

On App Service the data is in `/home/data/policy-desk` (JSON files, kept across redeployments); locally it is in `data\`. It contains no tokens or secrets. A `policy-desk.sqlite` from the old local version is not imported. `.webappignore` excludes `data\` from the deployment package.

Back up with History → "Export whole workspace (JSON)". The file contains snapshots, review notes and the latest 500 audit records. The SHA-256 detects changed snapshot content; it is not a tamper-proof signature. Exports contain internal information, so keep them safe.

### Restoring a workspace

Restoring never overwrites existing data. Put the backup on the machine running the command and restore into a **new data folder that does not exist**:

```powershell
npm run maintenance -- restore --backup .\policy-workspace-2026-12-30.json --data-dir .\data-restored
```

The command streams and verifies every snapshot hash, confirms a single tenant, and renames the temporary folder to the target only when done. To restore on App Service, place the backup where the console can read it, stop the app, rename `/home/data/policy-desk` to a sibling rollback folder, and restore with `/home/data/policy-desk` as the target. Verify and restart, and keep the rollback folder until you are sure. Do not commit exports to Git or include them in the deployment package.

### Snapshot retention and archiving

Pruning is a preview by default and deletes nothing. It groups by tenant, scope and capture mode and keeps the newest N versions per group (default 30). After reviewing the preview, give a new archive path outside the data folder and add `--apply`. The tool verifies and copies the snapshots to be removed, and deletes the originals only after archiving succeeds. Keep the archive in a protected backup location.

```powershell
# Preview: changes nothing
npm run maintenance -- prune --data-dir <data-dir> --tenant-id <tenant-id> --keep-per-scope 30

# Apply only after checking the preview and archive location
npm run maintenance -- prune --data-dir <data-dir> --tenant-id <tenant-id> --keep-per-scope 30 --archive-dir <new-archive-dir> --apply
```

To bring pruned versions back, stop the app and copy the archived `.json` and `.summary` files back into the `snapshots` subfolder. Removed versions no longer take part in comparisons. Pruning is never scheduled automatically and archives are never deleted.

## Limits

- Single instance only; do not scale out (data files have no cross-instance locking).
- The page refreshes every 10 seconds until the first capture finishes; after that, reload to see new scheduled versions.
- Azure public cloud only; sovereign clouds are not supported.
- A capture is several API calls (main lists read concurrently), not a transactionally consistent point in time; start and end times are kept. Do not read "not seen" as deleted or permanently retired: permissions and visibility can change.
- Definitions keep the current body returned at capture time; assignment `definitionVersion` and initiative reference versions are kept. Wildcards are not resolved to effective versions and historical definition versions are not captured. Initiatives may keep the latest or effective reference version expanded by the API.
- No Policy Insights compliance state, remediation, activity log or Azure RBAC audit: this tracks **policy settings and lifecycle** and is not proof of compliance.
- AI explanations call the new private model through App Service VNet Integration, and connect only when DNS resolves entirely to RFC1918 private IPv4 addresses, with no public fallback. This covers the model call only; other dependencies such as ARM and authentication are not made private by it. Input includes parts of policies and related assignments, so check your data processing policy first.
- After deploying, verify from the App Service network that the model host name resolves to the expected Private Endpoint IP, the Private Endpoint is approved, public access on the model is disabled, and a managed identity call to the model works. A successful Bicep build does not verify connectivity or quota.

## Removal

`azd down` does not delete the Entra app registration, the subscription-level custom roles and role assignments, or assignments you created by hand; remove those separately.

```powershell
azd down --purge   # also purges the soft-deleted Azure OpenAI resource; snapshots and notes on the app are lost, so export first
```

## Verification

```powershell
npm run check
npm test
```

Tests cover snapshot comparison, content fingerprints, deprecation evidence, paging, retries and errors, persistence across restarts, CSRF and Host checks, RBAC authorization and caching, refusing service when lookups fail or are unconfigured, capture, comparison, notes and export, tenant isolation, and the safeguards of the deployment endpoint script. Tests use simulated ARM responses.

The role lookup, the four policy list APIs (subscription) and the management group `atScope()` lists for assignments and exemptions were checked read-only against real ARM with a user identity. On the deployed app, managed identity capture of a subscription and Easy Auth browser sign-in (Admin) work, and a restart with unchanged content creates no new version. Not yet tested: the Reader role and unassigned accounts on the live site. If everyone sees `Sign-in required` after deployment, check the object ID claim in the sign-in details first.

## Official sources

- [App Service private endpoint](https://learn.microsoft.com/en-us/azure/app-service/overview-private-endpoint)
- [List Azure role assignments (REST)](https://learn.microsoft.com/azure/role-based-access-control/role-assignments-list-rest#list-role-assignments)
- [App Service access restrictions](https://learn.microsoft.com/en-us/azure/app-service/overview-access-restrictions)
- [Use a managed identity instead of a secret](https://learn.microsoft.com/azure/app-service/configure-authentication-provider-aad#use-a-managed-identity-instead-of-a-secret)
- [User sign-in consent and assignment](https://learn.microsoft.com/entra/identity/enterprise-apps/application-sign-in-unexpected-user-consent-prompt)
- [azd service packaging ignore files](https://learn.microsoft.com/azure/developer/azure-developer-cli/service-packaging-ignore-files)
- [Azure Policy definition metadata / version / deprecated](https://learn.microsoft.com/en-us/azure/governance/policy/concepts/definition-structure-basics)
