# Policy Desk — 私有網路上的 Azure Policy 版本管理

[English](README.en.md) | **繁體中文**

Node.js + Express，部署到 Azure App Service (Linux)，以 `azd` 安裝。中英文介面（預設英文）；對 Azure Policy 只做 GET。

- **只能從私有網路連線**：Private Endpoint，`publicNetworkAccess: Disabled`。這是部署後的預設值；想不經 VPN 快速從管理端開網站或上傳程式，需另外[開放指定的公網 IP](#開放指定公網-ip-連入選用)。
- **不需人工擷取**：App 以 system-assigned Managed Identity 經 ARM 讀取，啟動時與每 6 小時自動擷取，內容改變才建立新版本。
- **只有被指派的人能開啟**：App Service 驗證 (Microsoft Entra ID) 辨認使用者，再由 web app 上的 **Azure RBAC 角色**決定能否進入；無 client secret（使用受控識別的 federated credential）。
- **AI 按需解讀**：同一套 `azd` 範本建立專用 Azure OpenAI 資源、模型部署及 Private Endpoint；模型公網存取與金鑰驗證均停用。

> 人員在 web app 的 **Access control (IAM)** 管理，不需要到 Enterprise applications 指派。

## 系統介面

左側是功能選單，右上角可切換中文／English 與日間／夜間模式。以下截圖使用**本機的範例資料**，訂閱名稱、ID 與策略都是虛構的。

| 頁面 | 用途 |
|---|---|
| [總覽](#總覽) | 最新數量、策略儀表板、最新變更 |
| [策略清單](#策略清單) | 搜尋、篩選各訂閱的策略 |
| [版本差異](#版本差異) | 比較兩次擷取之間改了什麼 |
| [風險提醒](#風險提醒) | 官方汰除、讀不到的定義、即將到期的豁免 |
| [版本紀錄](#版本紀錄) | 歷次快照與 JSON 匯出 |
| [審查追蹤](#審查追蹤) | 負責人、審查狀態與操作紀錄 |
| [手動擷取](#手動擷取) | 立即撈取指定範圍（需 Admin） |
| [系統設定](#系統設定) | 自動擷取間隔與擷取範圍 |

「使用說明」頁另外說明判讀原則與限制。

### 總覽

儀表板依訂閱、效果、官方類別、指派層級、強制模式與審查狀態畫圖；點任一項目即可交叉篩選其他圖表。下方還有指派數量趨勢、明細與最新變更。

![總覽與策略儀表板](docs/screenshots/overview.png)

英文介面搭配夜間模式：

![Overview in English with dark mode](docs/screenshots/overview-dark-en.png)

### 策略清單

選擇快照與類型 (Assignments、Definitions、Initiatives、Exemptions)，用關鍵字或進階篩選找策略；「檢視／審查」可看原始 JSON 並記錄審查結果。

![策略清單](docs/screenshots/inventory.png)

### 版本差異

預設比較全部訂閱的兩個擷取時間點，列出新增、修改與本次未見的項目；也可改成單一範圍比較，並匯出差異 JSON。

![版本差異比對](docs/screenshots/compare.png)

### 風險提醒

列出官方 metadata 標示汰除的定義、讀不到的定義，以及已到期或 30 天內到期的豁免。

![風險提醒](docs/screenshots/lifecycle.png)

### 版本紀錄

每次內容有變動就保存一個版本，附 SHA-256，可下載單一版本或整個工作區的 JSON。

![版本紀錄](docs/screenshots/history.png)

### 審查追蹤

顯示哪一條策略由誰負責、目前狀態、到期日與套用的訂閱，下方是操作稽核歷程。

![審查追蹤](docs/screenshots/audit.png)

### 手動擷取

系統會依排程自動擷取；需要立即取得最新設定，或保存特定範圍的版本時才使用。只有 Admin 看得到。

![手動擷取](docs/screenshots/manual.png)

### 系統設定

設定自動擷取間隔（1–168 小時），查看下次擷取時間與各訂閱的擷取狀態。修改需要 Admin。

![系統設定](docs/screenshots/settings.png)

## 部署前提

- 工具：Azure Developer CLI (`azd`)、Azure CLI、Node.js 22.13 以上。Windows 可用：

  ```powershell
  winget install Microsoft.Azd
  winget install Microsoft.AzureCLI
  winget install OpenJS.NodeJS.LTS
  ```

- 部署者可在訂閱建立資源、自訂角色與角色指派（例如 Owner，或 Contributor 加 User Access Administrator），並可在 Entra 建立 App registration。
- 目標區域有 App Service B1 配額（不足時換區域，或設定 `APP_SERVICE_SKU`）。
- 目標區域與訂閱須有指定模型及部署類型的可用性與配額；模型、Private Endpoint 等會產生額外費用。預設為 Korea Central 的 `gpt-5.4-mini`、`DataZoneStandard`；使用前請核對模型版本、區域和資料處理要求。
- App 與模型資源預設同區，但 `DataZoneStandard` 的提示和回應可能在亞太資料區的其他地區處理，不保證只在韓國推論。Private Endpoint 保護 App 到模型端點的連線，並不改變模型的資料處理區域。若必須限制資料處理地理區域，請先評估可用的區域型 SKU 與費用。
- **`azd deploy` 必須在能以私有 IP 連到此 App 的機器上執行**（VPN／ExpressRoute／VNet 內的 jumpbox 或 self-hosted agent），因為部署端點 (SCM) 同樣不對外。`azd provision` 不受此限制。辦公室或家裡的一般電腦請看[從 VNet 外部署](#從-vnet-外部署選用)。

## 部署

以下指令都在專案資料夾（有 `azure.yaml` 的那一層）執行。

### 1. 登入

```powershell
azd auth login --tenant-id <tenant-id>
az login --tenant <tenant-id>
az account set --subscription <subscription-id>
```

### 2. 建立 azd 環境

```powershell
azd env new policy-desk
azd env set AZURE_SUBSCRIPTION_ID <subscription-id>
azd env set AZURE_LOCATION koreacentral
```

資源群組名稱為 `rg-<環境名稱>`。

### 3. 選用設定

不設定也能部署。完整清單見[設定](#設定azd-env-set)。

```powershell
# 模型區域不支援預設 SKU 時，明確指定符合資料駐留要求的其他區域：
# azd env set AZURE_OPENAI_LOCATION "<model-region>"

# 建議：使用使用者原本就連得到的 VNet（subnet 與 private DNS zone 的完整 resource ID）
azd env set EXISTING_PRIVATE_ENDPOINT_SUBNET_ID "/subscriptions/.../subnets/snet-pe"
azd env set EXISTING_INTEGRATION_SUBNET_ID "/subscriptions/.../subnets/snet-app-integration"
azd env set EXISTING_PRIVATE_DNS_ZONE_ID "/subscriptions/.../privateDnsZones/privatelink.azurewebsites.net"
azd env set EXISTING_OPENAI_DNS_ZONE_ID "/subscriptions/.../privateDnsZones/privatelink.openai.azure.com"

# 使用者或群組的 object ID，逗號分隔（部署者本人自動取得 Admin）
azd env set READER_PRINCIPAL_IDS "<object-id>,<object-id>"
```

若未指定既有 subnet，範本會建立一個**獨立的新 VNet**；您必須自行以 peering／VPN 讓部署機與使用者連得到它。
若指定既有 Private Endpoint subnet，也必須指定同一 VNet 內**不同的** App Service 整合 subnet；該 subnet 須適合 App Service 整合並委派給 `Microsoft.Web/serverFarms`。使用既有 DNS zone 時，須由網路管理者確認 zone 已連結到 App 的 VNet，且自訂 DNS 能正確解析。

### 4. 部署

在連得到私有網路的機器上，一個指令完成建立資源 (provision) 與上傳程式 (deploy)：

```powershell
azd up
```

從 VNet 外執行 `azd up` 時，資源會建立成功，但上傳程式會得到 `403 Ip Forbidden`，請改用下一節的步驟。

### 5. 確認結果

```powershell
azd env get-value WEB_APP_URL
```

從私有網路開啟網址並登入。部署者是 Admin。啟動後會立即擷取一次，完成前頁面每 10 秒自動更新。其他使用者的權限見[存取權](#存取權azure-rbac)。

### 6. 之後的更新

| 情況 | 指令 |
|---|---|
| 只改程式 | `azd deploy` |
| 改了 `azd env` 設定或 `infra\` | `azd provision --preview` 看過變更後，執行 `azd provision` |
| 兩者都改 | `azd up` |

- `azd provision` 會以範本內容覆蓋 App 的應用程式設定，並把公用網路存取設回 Disabled；在入口網站手動改過的項目要重新確認。
- `azd env` 的設定存在本機 `.azure\`。換電腦部署前要重新 `azd env set`，否則會套回預設值（例如 `POLICY_SCOPES` 變回只抓目前訂閱）。

### 重新建立環境時

刪除後重建，或改用新的環境名稱／區域時，web app 會得到**新的 Managed Identity**：

- 手動授予的權限（management group 或 tenant 的角色指派）要重新指派。
- web app 上給使用者的 Reader／Admin 角色要重新指派。
- 快照與審查備註存在舊 App 上，刪除前先到「版本紀錄 → 匯出完整工作區 JSON」。

## 從 VNet 外部署（選用）

`scripts/scm-access.mjs` 會在部署期間暫時啟用公用網路存取，並只放行部署機 IP 連部署端點 (SCM)。主站靠預設 `Deny` 擋下公網；**若主站存取限制裡另有 Allow 規則，那些 IP 在開放期間可以連到登入頁**，執行前請先檢查。它**不是 azd hook**，需手動執行。

```powershell
az login
$env:ALLOW_TEMPORARY_SCM_ACCESS = "true"
# $env:DEPLOYER_IP = "203.0.113.10"   # 未設定時向 api.ipify.org 查詢
azd provision
foreach ($n in 'AZURE_SUBSCRIPTION_ID','AZURE_RESOURCE_GROUP','WEB_APP_NAME') { Set-Item "env:$n" (azd env get-value $n) }
node scripts/scm-access.mjs open
azd deploy
node scripts/scm-access.mjs close   # 部署失敗也一定要執行
```

執行完請到入口網站確認公用網路存取為 Disabled。之後只更新程式時，略過 `azd provision`，其餘相同。

## 開放指定公網 IP 連入（選用）

管理者想快速連線、或要限定某個固定 IP（例如辦公室）時使用。需要**同時**開啟公用網路存取並加入 IP 允許規則。這會讓網站多一個公網入口，不需要時請關閉。

| 要做的事 | 需要開公網 IP 嗎 |
|---|---|
| `azd provision`、入口網站改設定、`az` 管理指令 | 不需要（走 Azure Resource Manager） |
| 從公網開啟網站 | 需要，網站的規則 |
| 從公網執行 `azd deploy` | 需要，部署端點 (SCM) 的規則 |

先加規則，再開公用網路存取：

```powershell
$rg  = azd env get-value AZURE_RESOURCE_GROUP
$app = azd env get-value WEB_APP_NAME
$ip  = "203.0.113.10/32"   # 換成您的對外 IP

# 網站
az webapp config access-restriction add -g $rg -n $app --rule-name admin-ip --action Allow --ip-address $ip --priority 200
# 部署端點（要從這個 IP 執行 azd deploy 才需要）
az webapp config access-restriction add -g $rg -n $app --scm-site true --rule-name admin-ip --action Allow --ip-address $ip --priority 200

az webapp update -g $rg -n $app --set publicNetworkAccess=Enabled

# 確認只有預期的 Allow 規則
az webapp config access-restriction show -g $rg -n $app
```

不用時關閉：

```powershell
az webapp update -g $rg -n $app --set publicNetworkAccess=Disabled
az webapp config access-restriction remove -g $rg -n $app --rule-name admin-ip
az webapp config access-restriction remove -g $rg -n $app --scm-site true --rule-name admin-ip
```

- IP 規則只管公網入口；經 Private Endpoint 的連線不受影響。
- 開放 IP 後，仍要 Microsoft Entra 登入且有 Policy Desk 角色才能使用。
- 這是 Linux app，變更 `publicNetworkAccess` 會重新啟動。
- `azd provision` 和 `scm-access.mjs close` 都會把公用網路存取設回 Disabled，需要時重新開啟，並確認規則還在。
- 對外 IP 會隨網路環境改變，連不上時先確認目前的 IP。

官方文件：[App Service access restrictions](https://learn.microsoft.com/en-us/azure/app-service/overview-access-restrictions)、[App Service private endpoint](https://learn.microsoft.com/en-us/azure/app-service/overview-private-endpoint)、[控制平面與資料平面](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/control-plane-and-data-plane)。

## 部署常見問題

| 現象 | 原因與處理 |
|---|---|
| `azd deploy` 出現 `403 Ip Forbidden` | 本機 IP 連不到部署端點。改在私有網路執行，或照[從 VNet 外部署](#從-vnet-外部署選用)。 |
| `Authorization_RequestDenied` | 沒有建立 app registration 的權限，見[下方說明](#租戶不允許建立-app-registration-時)。 |
| 模型部署失敗（配額或區域） | 調整 `AZURE_OPENAI_LOCATION`、`AZURE_OPENAI_DEPLOYMENT_SKU` 或 `AZURE_OPENAI_CAPACITY` 後重跑 `azd provision`。 |
| App Service 配額不足 | 換 `AZURE_LOCATION`，或設定 `APP_SERVICE_SKU`。 |
| 只看到一個訂閱 | 預設只抓部署所在的訂閱，見[涵蓋整個 tenant 的訂閱](#涵蓋整個-tenant-的訂閱)。 |
| 登入後出現 403 | 帳號沒有 Policy Desk 角色（訂閱 Owner 也一樣），見[存取權](#存取權azure-rbac)。 |
| 瀏覽器打不開網站 | 不在私有網路，或 `privatelink.azurewebsites.net` 的 DNS 沒有解析到 Private Endpoint。 |

## Azure Policy 讀取權限

範本建立自訂角色 `Policy Desk Policy Read (…)`，只含 Azure Policy 物件與訂閱清單的讀取動作，並在**部署所在的訂閱**指派給 web app 的 system-assigned identity（僅當 `POLICY_SCOPES` 包含該訂閱或其 resource group 時；resource group scope 也需要訂閱層級的指派，才能讀取 definitions）。

其他訂閱或 management group 的 scope 需另行授權，身分以 `azd env get-value WEB_APP_PRINCIPAL_ID` 取得。授權前該 scope 的擷取會失敗並每 5 分鐘重試。定義在 management group 且未出現在訂閱清單中的 definition 會標示為無法存取。

## 涵蓋整個 tenant 的訂閱

設定 `POLICY_SCOPES=all-subscriptions` 後，每次排程擷取都會列舉 web app 身分讀得到、同一 tenant 且狀態為 Enabled 的訂閱（版本以訂閱名稱命名），新增訂閱不需重新部署。也可同時列出其他 scope，以逗號分隔。分兩步設定：

1. 在 **tenant root management group** 授權一次（範本不會代為執行；需要在該範圍可建立角色與指派，Global Administrator 需先啟用 [Elevate access](https://learn.microsoft.com/azure/role-based-access-control/elevate-access-global-admin)）。把下列內容存成 `tenant-role.json`，`<tenant-id>` 換成租戶 ID：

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

2. 開啟自動列舉：

```powershell
azd env set POLICY_SCOPES all-subscriptions
azd provision
```

不需要涵蓋整個 tenant，或沒有 root 的授權權限時，可把步驟 1 換成在某個 management group 指派內建 `Reader`，只會抓到它底下的訂閱。`Reader` 能讀取所有資源，範圍比上面的自訂角色大。

```powershell
az role assignment create --assignee-object-id (azd env get-value WEB_APP_PRINCIPAL_ID) --assignee-principal-type ServicePrincipal --role Reader --scope "/providers/Microsoft.Management/managementGroups/<management-group-id>"
```

注意事項：

- 任何有 Policy Desk Reader 角色的人都能看到**所有**被擷取訂閱的策略，即使他本人對該訂閱沒有 Azure 權限。
- 每個訂閱的快照都包含完整內建定義清單，訂閱多時儲存量與擷取時間會成倍增加；部署前請評估。重啟後第一次擷取要逐一驗證各訂閱的舊版本，期間頁面回應會變慢。

## 租戶不允許建立 app registration 時

部署失敗並出現 `Authorization_RequestDenied` 代表您的帳號不能建立 app registration。擇一：

1. 請管理員指派 [Application Developer](https://learn.microsoft.com/entra/identity/role-based-access-control/permissions-reference#application-developer) 角色（或以 PIM 啟用），再執行 `azd provision`。
2. `azd env set CREATE_ENTRA_APP false` 後部署。此時沒有登入功能，網站拒絕所有請求（仍會擷取資料）。之後請管理員建立單一租戶 app registration：啟用 ID token、redirect URI `https://<app>.azurewebsites.net/.auth/login/aad/callback`，並加上 federated credential（issuer `https://login.microsoftonline.com/<tenant>/v2.0`、subject 為 `azd env get-value AUTH_IDENTITY_PRINCIPAL_ID`、audience `api://AzureADTokenExchange`）。再執行 `azd env set EXISTING_ENTRA_APP_CLIENT_ID <client-id>` 與 `azd provision`。

## 部署後必做

通常沒有。登入只用來辨認使用者，使用者第一次登入時可自行同意。若您的租戶**禁止使用者同意**，請管理員到 Enterprise applications → Policy Desk → Permissions → **Grant admin consent**。App 的 client ID：

```powershell
azd env get-value ENTRA_APP_CLIENT_ID
```

## 存取權（Azure RBAC）

| 角色（指派在 web app 上） | 可做的事 |
|---|---|
| `Policy Desk Reader (…)` | 檢視、比對、匯出 |
| `Policy Desk Admin (…)` | 另可手動擷取、寫審查備註、修改擷取間隔、按需執行 AI 解讀 |

在 Azure 入口網站開啟這個 web app → **Access control (IAM)** → Add role assignment，指派給使用者或群組。部署者本人自動取得 Admin；也可用 `ADMIN_PRINCIPAL_IDS`／`READER_PRINCIPAL_IDS` 在部署時指派。

- App 以自己的 Managed Identity 查詢使用者在 web app 上**有效的**角色指派（含上層繼承與群組）。只認這兩個角色：訂閱 Owner 若未被指派，一樣進不去。
- 租戶內任何帳號都能完成登入，沒有角色者收到 403。查詢失敗時一律拒絕 (503)。
- 查詢結果快取：移除指派後最久約 5 分鐘失效；新指派約 30 秒後重查（另加 Azure 本身的傳播時間）。
- 不評估 deny assignment。PIM 的「eligible」指派需啟用後才算。
- 從環境變數移除 ID **不會**刪除既有指派，請在 IAM 移除。

## 設定（`azd env set`）

| 變數 | 預設 | 說明 |
|---|---|---|
| `POLICY_SCOPES` | 目前訂閱 | 逗號分隔的 subscription／resource group／management group scope，或 `all-subscriptions` |
| `CAPTURE_INTERVAL_HOURS` | `6` | 1–168。這是預設值；在「系統設定」頁儲存過間隔後，以畫面上的值為準（存於資料目錄的 `settings.json`，重新部署後保留） |
| `APP_SERVICE_SKU` | `B1` | 須支援 Private Endpoint 與 Always On |
| `AZURE_LOCATION` | `koreacentral` | App 與網路資源的區域 |
| `ADMIN_PRINCIPAL_IDS`／`READER_PRINCIPAL_IDS` | 空 | 部署時指派角色的使用者或群組 object ID，逗號分隔 |
| `CREATE_ENTRA_APP` | `true` | 部署者不能建立 app registration 時設 `false` |
| `EXISTING_ENTRA_APP_CLIENT_ID` | 空 | 管理員代建的 app registration client ID |
| `EXISTING_PRIVATE_ENDPOINT_SUBNET_ID` | 空 | 使用既有 subnet |
| `EXISTING_INTEGRATION_SUBNET_ID` | 空 | 使用既有 PE subnet 時必填；同 VNet 的獨立 App Service 整合 subnet |
| `EXISTING_PRIVATE_DNS_ZONE_ID` | 空 | 使用既有 `privatelink.azurewebsites.net` zone |
| `EXISTING_OPENAI_DNS_ZONE_ID` | 空 | 使用既有 `privatelink.openai.azure.com` zone |
| `SKIP_PRIVATE_DNS` | `false` | DNS 紀錄由 Azure Policy 等集中管理時設 `true` |
| `VNET_ADDRESS_PREFIX`／`PRIVATE_ENDPOINT_SUBNET_PREFIX` | `10.90.0.0/24`／`/27` | 僅新建 VNet 時使用 |
| `INTEGRATION_SUBNET_PREFIX` | `10.90.0.32/27` | 僅新建 VNet 時使用；不可與其他 subnet 重疊 |
| `AZURE_OPENAI_LOCATION` | 空（同 `AZURE_LOCATION`） | 新建模型資源的區域；可與 App 不同，私人端點仍在 VNet 區域。請確認資料處理位置、SKU 與配額 |
| `AZURE_OPENAI_MODEL`／`AZURE_OPENAI_MODEL_VERSION` | `gpt-5.4-mini`／`2026-03-17` | 模型及版本；須支援 structured outputs |
| `AZURE_OPENAI_DEPLOYMENT`／`AZURE_OPENAI_DEPLOYMENT_SKU`／`AZURE_OPENAI_CAPACITY` | `policy-analysis`／`DataZoneStandard`／`10` | 部署名稱、類型及容量；可用性與計費依區域及配額而異 |

## 本機開發

需要 Node.js 22.13 以上。以目前 `az login` 身分讀取，只綁定 `127.0.0.1`。

```powershell
npm ci
az login
$env:POLICY_SCOPES = "/subscriptions/<id>"
npm start   # http://localhost:4310
```

## 功能

- 快照保存完整 assignments（含 parameters、notScopes、enforcementMode、overrides、identity）、definitions、initiatives、可讀取 exemptions。
- 支援 subscription、resource group、management group scope；前兩者可選擇是否包含下層 assignments，上層繼承仍包含。management group 只列出該群組與其上層的 assignments（ARM 要求帶 `$filter`，不含下層訂閱）。
- resource group 的 definition 清單從其 subscription 讀取；definition 清單因此可能包含未被該 RG 指派使用的 definitions。
- 自動追蹤 assignment 與 initiative 參照，擷取引用的 definition；所有清單處理 `nextLink`、去除重複 ID；429／5xx 有有限重試與單次 timeout。
- 不可透過 API 更新／刪除的版本快照、SHA-256 完整性檢查、版本註記。
- 「全部訂閱」比對（預設，總覽的最新變更也用它）：比較兩個擷取時間點，每個訂閱與自己的舊版本比較，同一筆上層指派的變更只列一次；之前沒有任何訂閱看過的物件列為新增（指本工具第一次看到），讀不到的訂閱列為本次未見。手動擷取的特定範圍用「單一範圍」比對。
- 同 tenant／scope／擷取模式的新舊快照比對；新增、本次未見、修改，顯示 JSON pointer 路徑與前後值。
- 「版本差異」優先顯示 Assignment 與 Exemption，並可依物件類型篩選。只改名稱或描述（包含 Definition／Initiative 的參數說明）的項目獨立計數，預設摺疊；不計入設定變更，但仍保留原始前後值、單筆解讀與完整匯出。目標名稱含韓文且同一物件的基準快照有不含韓文的名稱時，清單沿用基準名稱，展開可見目標原文；沒有這樣的基準名稱時不猜譯。這些標示只描述擷取到的差異，不能證明實際策略行為不變。
- Admin 可在「版本差異」對單筆 Assignment、Exemption、Initiative 或 Definition 按需執行 AI 解讀；程式先計算差異，模型只接收該變更及相關設定，不會修改 Azure。全部訂閱模式選一個具有前後快照的範圍分析，畫面標示該範圍；不同範圍的相關設定可能不同，新納入或消失的範圍若無前後快照則不能執行分析。結果是建議而非合規證明，須核對畫面中的證據。
- 比較總覽依全部設定差異列出 Assignment、Exemption、Initiative 與 Definition 的新增、修改、本次未見數量及變更類型，不受清單篩選影響。指派分類沿用進階篩選的官方類別、效果與強制模式；豁免摘要顯示豁免類別、相關指派類別與到期日；Initiative／Definition 依成員、規則、參數及治理中繼資料等類型歸納。細節清單顯示前 20 筆並標示其餘數量，統計涵蓋全部設定差異。Admin 可要求 AI 只解讀這份結構化總覽；只有名稱或描述差異時不呼叫整體 AI。AI 的影響判讀須引用對應分類摘要，且不能證明實際生效或合規。
- 整體分析以一筆精簡的摘要模型呼叫完成；模型限流時會依服務建議等待並有限次重試。分析在背景執行，同一執行個體一次只能執行一項整體分析；結果只保留於記憶體 30 分鐘，重新啟動後需重新執行。清單篩選不影響分析範圍；特定 Policy 的詳細判讀仍使用「解讀此變更」。
- AI 解讀依執行時的介面語言產生英文或繁體中文；切換語言後需重新執行分析，原始證據與資源名稱保持原文。
- AI 輸入包含適用的指派、參照的定義／initiative、相關豁免與擷取警示；讀不到的參照明確標示，輸入超過 100 KB 會拒絕而不靜默截斷。模型無法證明實際生效版本、受影響資源、強制執行或合規狀態。
- 忽略 JSON 物件鍵排序與 ARM `systemData` 差異；保留陣列順序、完整原始資料。
- 只從 `properties.metadata.deprecated` 判斷官方 deprecated，不從名稱猜測。404「本次查不到」、403「無法存取」分開；顯示直接與 initiative 間接受影響 assignments。
- 主 assignments／definitions／initiatives 清單失敗不保存快照。Exemption 或引用 definition 的 403／404 會保存明確警示；相關缺失資料不算作新增或移除。
- 豁免已到期／30 天內到期提醒；owner、狀態、決策備註、到期日與每次更新的稽核紀錄。「治理追蹤」顯示策略名稱、類型、引用定義與所屬訂閱，可直接打開詳情。
- 快照、差異及完整工作區 JSON 下載，可供備份與外部 Git 流程使用。**不會自動 git init、commit 或推送**。
- 策略清單搜尋（多個詞需全部符合）、類型切換、分頁（由伺服器分頁，每頁 30 筆）與 JSON 詳情。
- 進階篩選：官方類別、效果（目前／預設）、可選效果、控制性質、原則類型、生命週期、指派狀態、所屬 Initiative、資源提供者、評估模式、強制模式、範圍層級、豁免類別、到期狀態、審查狀態（依清單類型顯示適用者）。效果與指派狀態由定義內容和指派參數推算，不是即時合規評估。
- 讀取時顯示進度條與已等待秒數；通知固定在畫面最上層；擷取與匯出有進度對話框。回應以 gzip 壓縮傳輸。
- 總覽的策略儀表板：依訂閱、效果、官方類別、指派層級、強制模式、審查狀態的圖表，點選即交叉篩選，另有指派數量趨勢與明細。多個訂閱繼承的同一筆指派只計一次。
- 左側「手動擷取」頁立即撈取指定範圍；「系統設定」頁調整自動擷取間隔並查看下次擷取時間與擷取範圍。
- 介面可一鍵切換中文／English 與日間／夜間模式（記在瀏覽器；預設英文，主題預設跟隨系統）。新增畫面文字時要在 `public/i18n.js` 補英文，測試會檢查漏翻。
- 無正式資料時呈現空狀態，不自動種入 demo／mock 資料。

## 資料與備份

App Service 上的資料在 `/home/data/policy-desk`（JSON 檔，重新部署後保留）；本機在 `data\`。不含 token 或 secret。原本機版的 `policy-desk.sqlite` 不會匯入。部署套件以 `.webappignore` 排除 `data\`。

備份可用「版本紀錄 → 匯出完整工作區 JSON」。此檔包含快照、審查備註與最近 500 筆稽核紀錄；SHA-256 用於偵測快照內容改變，不是防惡意竄改的數位簽章。匯出檔含組織內部資訊，請妥善保管。

### 還原工作區

還原不會覆寫現有資料；請先把備份檔放到執行維護命令的機器，再還原到**不存在的新資料目錄**：

```powershell
npm run maintenance -- restore --backup .\policy-workspace-2026-12-30.json --data-dir .\data-restored
```

命令會逐筆串流讀取及驗證快照雜湊，確認同一 tenant，完成後才將暫存目錄改名為目標目錄。若在 App Service 復原，先把備份檔安全地放到主控台可讀取的位置並停止應用程式；將 `/home/data/policy-desk` 改名為同層的回復用目錄，再把維護命令的目標設為 `/home/data/policy-desk`。驗證還原結果並重新啟動後，先保留回復用目錄，確認正常再另行清理。不要把匯出檔提交到 Git 或放進部署套件。

### 快照保留與封存

保留清理預設只預覽、不刪除；依 tenant、scope 及擷取模式分組，保留每組最新 N 個版本（預設 30）。先檢視預覽，再指定一個新的、位於資料目錄之外的封存路徑並加上 `--apply`。工具會先驗證並複製待清理快照及摘要到封存目錄，封存完成後才移除原檔；封存路徑應位於受保護的備份位置。

```powershell
# 預覽：不會變更任何資料
npm run maintenance -- prune --data-dir <data-dir> --tenant-id <tenant-id> --keep-per-scope 30

# 確認預覽及封存位置後才套用
npm run maintenance -- prune --data-dir <data-dir> --tenant-id <tenant-id> --keep-per-scope 30 --archive-dir <new-archive-dir> --apply
```

如需從封存救回已清理的版本，將封存目錄中的 `.json` 與 `.summary` 檔案複製回該資料目錄的 `snapshots` 子目錄；請先停止應用程式。清理後，已移除版本不再參與畫面上的差異與時間點比對。此功能不會自動排程清理，也不會自動刪除封存檔。

## 限制與判讀

- 單一執行個體；請勿擴充為多個 instance（資料檔沒有跨執行個體鎖定）。
- 頁面在首次擷取完成前每 10 秒自動更新；之後請重新整理以看到排程擷取的新版本。
- Azure public cloud only；不支援 sovereign cloud。
- 擷取是多個 API 呼叫（主要清單同時讀取），不是同一時間點的交易一致性快照，保留開始及完成時間。不要將「本次未見」直接解讀為已刪除或永久汰除，權限與可見性也可能改變。
- Definitions 保存當次 GET／list 回傳的目前 body；保留 assignments 的 `definitionVersion` 與 initiatives 的 reference version。尚未解析 wildcard 到實際有效版本，也不擷取所有歷史 definition versions。Initiative 可保存 API 展開的 latest／effective reference version。
- 不包含 Policy Insights compliance state、remediation、activity log 或 Azure RBAC 權限審計；這是**策略設定與生命週期追蹤**，不是即時合規證明。
- AI 解讀透過 App Service 的 VNet Integration 呼叫新建的私人模型；只有 DNS 全部解析為 RFC1918 私有 IPv4 才會連線，不接受公網位址或公網備援。此限制針對模型呼叫，既有的 ARM、身分驗證等相依連線不因而自動私有化。輸入包含部分策略與相關指派，請先確認組織資料處理政策；超過大小限制會拒絕分析而非靜默截斷。
- 部署後須從 App Service 實際網路環境確認模型主機名稱解析到預期 Private Endpoint IP、Private Endpoint 已核准、模型公網存取已停用，並測試 Managed Identity 的模型呼叫；Bicep 編譯成功不代表私有連線或模型配額已驗證。

## 移除

`azd down` 不會刪除 Entra App registration，也不會刪除訂閱層級的自訂角色與角色指派（以及您手動建立的指派），請另行移除。

```powershell
azd down --purge   # 連同軟刪除的 Azure OpenAI 資源一併清除；App 上的快照與備註也會消失，請先匯出
```

## 驗證

```powershell
npm run check
npm test
```

測試覆蓋快照差異、內容指紋、汰除證據、分頁／重試／錯誤、重啟持久化、CSRF／Host、RBAC 角色授權與快取、查詢失敗或未設定時拒絕服務、擷取／比對／notes／匯出、tenant 隔離，以及部署端點開放腳本的防呆。測試使用模擬的 ARM 回應。
角色查詢、四個 Policy 清單 API（訂閱）與 management group 的 assignments／exemptions `atScope()` 清單已用使用者身分對真實 ARM 唯讀確認；部署後的 App 以 Managed Identity 擷取訂閱成功，Easy Auth 瀏覽器登入（Admin）正常，重新部署重啟後內容沒變時不重複建版本。尚未實測：Reader 角色與未指派帳號在線上的行為。若部署後所有人都看到 `Sign-in required`，先查登入資訊中的 object ID claim。

## 官方來源

已透過 Microsoft Learn MCP 查閱：

- [App Service private endpoint](https://learn.microsoft.com/en-us/azure/app-service/overview-private-endpoint)
- [List Azure role assignments (REST)](https://learn.microsoft.com/azure/role-based-access-control/role-assignments-list-rest#list-role-assignments)
- [App Service access restrictions](https://learn.microsoft.com/en-us/azure/app-service/overview-access-restrictions)
- [Use a managed identity instead of a secret](https://learn.microsoft.com/azure/app-service/configure-authentication-provider-aad#use-a-managed-identity-instead-of-a-secret)
- [User sign-in consent and assignment](https://learn.microsoft.com/entra/identity/enterprise-apps/application-sign-in-unexpected-user-consent-prompt)
- [azd service packaging ignore files](https://learn.microsoft.com/azure/developer/azure-developer-cli/service-packaging-ignore-files)
- [Azure Policy definition metadata / version / deprecated](https://learn.microsoft.com/en-us/azure/governance/policy/concepts/definition-structure-basics)
