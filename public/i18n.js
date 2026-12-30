// The Chinese text shown on the page is the key; this table holds its English. Untranslated text stays as it is.
export const EN = {
  // Navigation and page headings
  '跳到主要內容': 'Skip to main content', '讀取中': 'Loading', '主要導覽': 'Main navigation', '管理工作台': 'Workspace',
  '總覽': 'Overview', '擷取與治理摘要': 'Status and highlights',
  '策略清單': 'Policies', '搜尋與篩選': 'Search and filter',
  '版本差異': 'Changes', '比較不同時間': 'Compare over time',
  '風險提醒': 'Risks', '汰除與豁免': 'Deprecations and exemptions',
  '版本紀錄': 'History', '快照與匯出': 'Snapshots and export',
  '審查追蹤': 'Reviews', '負責人與歷程': 'Owners and audit log',
  '使用說明': 'Help', '判讀與限制': 'How to read the data',
  '目前的策略數量、最新變更，以及各訂閱的狀態。': 'Current policy counts, the latest changes and the state of each subscription.',
  '查看各訂閱下了哪些策略；可搜尋、篩選，並記錄審查結果。': 'See which policies apply in each subscription; search, filter and record reviews.',
  '比較兩個時間點之間新增、修改或消失的策略設定。': 'See what was added, changed or no longer seen between two points in time.',
  '官方標示汰除、讀不到的定義，以及即將到期的豁免。': 'Deprecated definitions, unreadable references and exemptions about to expire.',
  '每次擷取保存的版本，可下載 JSON 備份。': 'Every saved version, with JSON download for backup.',
  '誰負責哪一條策略、決定了什麼、何時到期。': 'Who owns which policy, what was decided and when it is due.',
  '這套工具怎麼看、有哪些限制。': 'How to read this tool and where its limits are.',
  '以 Managed Identity 讀取。': 'Read with a managed identity.', '不部署、不修改 Azure 策略。': 'Never deploys or changes Azure Policy.',
  '登出': 'Sign out', '夜間模式': 'Dark mode', '日間模式': 'Light mode',
  'Policy Desk｜策略版本管理工作台': 'Policy Desk | Policy version workspace',

  // Overview
  '看最新變更': 'See latest changes', '比較兩次擷取之間的差異': 'Compare the last two captures',
  '找策略': 'Find a policy', '依類別、效果、指派狀態篩選': 'Filter by category, effect or assignment',
  '追蹤處置': 'Track follow-up', '查看負責人、備註與到期日': 'Owners, notes and due dates',
  '各訂閱的最新版本': 'Latest version per subscription', '最新變更（與上一次擷取比較）': 'Latest changes (since the previous capture)',
  '最新擷取摘要': 'Latest capture',

  // Dashboard, manual capture and settings
  '手動擷取': 'Manual capture', '立即撈取指定範圍': 'Capture a scope now', '系統設定': 'Settings', '自動擷取排程': 'Capture schedule',
  '指定訂閱或範圍，立即撈取並保存一個版本。': 'Pick a subscription or scope, capture it now and save a version.',
  '設定系統多久自動撈取一次 Azure Policy。': 'Choose how often Azure Policy is captured automatically.',
  '系統已依排程自動擷取；需要立即取得最新設定，或保存特定範圍的版本時才使用。': 'Captures already run on a schedule. Use this to get the latest settings now, or to save a version of a specific scope.',
  '策略儀表板': 'Policy dashboard', '點圖表中的項目即可交叉篩選其他圖表，再點一次取消。多個訂閱繼承的同一筆指派只計一次。': 'Click an item in a chart to filter the others; click it again to clear. An assignment inherited by several subscriptions is counted once.',
  '整理儀表板資料': 'Preparing the dashboard', '擷取進行中，完成後顯示儀表板。': 'Capture in progress; the dashboard appears when it finishes.',
  '各訂閱的適用指派': 'Assignments per subscription', '效果分布': 'Effects', '指派層級': 'Assigned at', '沒有資料。': 'No data.',
  '另有 {n} 個較少的項目未顯示': '{n} smaller item(s) not shown', '指派數量趨勢': 'Assignments over time',
  '目前只有一個擷取時間點；之後設定改變時會出現趨勢。': 'Only one capture so far; the trend appears once something changes.',
  '各訂閱適用指派的合計（繼承的指派在每個訂閱各算一次）；只受訂閱篩選影響。': 'Sum of the assignments that apply to each subscription (inherited ones count once per subscription); only the subscription filter affects it.',
  '涵蓋訂閱 / 範圍': 'Subscriptions / scopes', '符合篩選的指派': 'Matching assignments', '其中不強制': 'Not enforced', '30 天內到期或已到期的豁免': 'Exemptions expired or expiring in 30 days',
  '清除全部篩選': 'Clear all filters', '符合篩選的指派明細': 'Matching assignments in detail', '名稱': 'Name', '效果': 'Effect',
  '每隔幾小時自動擷取一次': 'Capture automatically every (hours)', '1 小時': '1 hour', '6 小時': '6 hours', '12 小時': '12 hours', '每天': 'Daily', '每週': 'Weekly',
  '可設定 1 到 168 小時。儲存後立即套用；若距上次擷取已超過新的間隔，會馬上擷取一次。擷取失敗時 5 分鐘後重試。': '1 to 168 hours. Applies as soon as you save; if the new interval has already passed since the last capture, one runs right away. Failed captures retry after 5 minutes.',
  '儲存設定': 'Save', '設定已儲存，排程已更新。': 'Saved; the schedule is updated.', '擷取範圍': 'Captured scopes',
  '由部署設定 POLICY_SCOPES 與受控識別的權限決定，這裡僅供查看。': 'Set by the POLICY_SCOPES deployment setting and the managed identity\'s permissions; shown here for reference.',
  '每 {n} 小時': 'Every {n} hour(s)', '目前間隔': 'Current interval', '下次自動擷取': 'Next automatic capture', '擷取進行中': 'Capture in progress', '尚未排定': 'Not scheduled yet',
  '部署預設值': 'Deployment default', '最後修改': 'Last changed', '尚未在畫面上修改': 'Not changed here yet', '最後檢查': 'Last checked', '狀態': 'Status', '正常': 'OK', '等待中': 'Waiting',
  '擷取間隔必須是 1 到 168 的整數小時。': 'The interval must be a whole number of hours from 1 to 168.',
  '可存取訂閱': 'Accessible subscriptions', '按右側按鈕載入訂閱': 'Use the button to load subscriptions', '載入 Azure 訂閱': 'Load subscriptions',
  '/subscriptions/訂閱ID 或 /providers/Microsoft.Management/managementGroups/名稱': '/subscriptions/{id} or /providers/Microsoft.Management/managementGroups/{name}',
  '版本註記': 'Version note', '例：月度基準 / 變更後驗證': 'e.g. monthly baseline / after change', '含下層 assignments（上層繼承仍包含）': 'Include child assignments (inherited ones are always included)',
  '擷取並建立版本': 'Capture a version', '選擇訂閱': 'Choose a subscription',
  '歷史快照': 'Snapshots', '擷取警示': 'Capture warnings', '最新版本': 'Latest version',
  '尚無快照。首次自動擷取完成後會顯示在這裡。': 'No snapshots yet. They appear here after the first scheduled capture.',
  '上方數字來自最新建立的版本：{name}': 'The counts above are from the newest version: {name}',
  '訂閱 / 範圍': 'Subscription / scope', '版本時間': 'Version time', '警示': 'Warnings', '詳情': 'Details', '查看策略': 'View policies',
  '擷取失敗': 'Capture failed', '自動擷取進行中，完成後頁面會自動更新。': 'Capturing now; the page updates when it finishes.',
  '尚未設定 POLICY_SCOPES。': 'POLICY_SCOPES is not configured.', '最後檢查：{time}（{n} 個範圍）': 'Last checked: {time} ({n} scopes)',
  '擷取進行中，完成後顯示變更。': 'Capture in progress; changes appear when it finishes.',
  '目前只有一個擷取時間點；之後設定改變或新增訂閱時會自動顯示。': 'Only one capture so far; changes appear after a setting changes or a subscription is added.',
  '比較最近兩次擷取': 'Comparing the last two captures', '全部訂閱': 'All subscriptions', '查看差異': 'View changes',
  '（適用指派 {n} 筆）': ' ({n} assignments apply)', '新納入 {n} 個訂閱 / 範圍。': '{n} new subscription(s) / scope(s).',
  '之前沒有任何訂閱看過的物件計入「新增」；其他訂閱早就有的上層指派不重複計算。': 'Objects no subscription had before count as added; inherited assignments others already had are not counted again.',
  '{n} 個訂閱 / 範圍本次讀不到': '{n} subscription(s) / scope(s) no longer readable',
  '（權限移除或已停用），其中物件列為「本次未見」，不代表策略已刪除。': ' (access removed or disabled). Their objects are listed as not seen; this does not mean the policy was deleted.',
  '擷取有 {n} 項警示；缺少資料不得解讀為已刪除。': '{n} capture warning(s). Missing data must not be read as deletion.',

  // Policies
  '快照': 'Snapshot', '類型': 'Type', '搜尋': 'Search', '名稱、ID、參數或效果；空格分隔代表都要符合': 'Name, ID, parameter or effect; separate words must all match',
  '進階篩選': 'Advanced filters', '清除搜尋與篩選': 'Clear search and filters', '已套用 {n} 個條件': '{n} filter(s) applied',
  '選項後的數字是套用其他條件後的筆數。效果與指派狀態由定義內容和指派參數推算，不是即時合規評估。': 'Counts reflect the other filters. Effect and assignment status are derived from definitions and parameters, not live compliance.',
  '全部': 'All', '{label}（{count}）': '{label} ({count})', '讀取策略清單': 'Loading policies', '尚無快照。': 'No snapshots yet.',
  '{n} 筆': '{n} items', '上一頁': 'Previous', '下一頁': 'Next', '名稱 / ID': 'Name / ID', '效果 / 版本': 'Effect / version', '參照 / Scope': 'Reference / scope', '審查': 'Review',
  '不強制': 'Not enforced', '版本 {v}': 'Version {v}', '未指定': 'not set', '檢視 / 審查': 'View / review', '沒有符合條件的策略。': 'No policies match.',

  // Filters (labels come from the server)
  '官方類別': 'Category', '效果（目前／預設）': 'Effect (current / default)', '可選效果': 'Allowed effects', '控制性質': 'Control nature', '原則類型': 'Policy type',
  '生命週期': 'Lifecycle', '指派狀態': 'Assignment status', '所屬 Initiative': 'Initiative', '資源提供者': 'Resource provider', '評估模式': 'Mode',
  '強制模式': 'Enforcement', '範圍層級': 'Scope level', '豁免類別': 'Exemption category', '到期狀態': 'Expiry', '審查狀態': 'Review status',
  '技術原則': 'Technical', '人工聲明 (Manual)': 'Manual attestation', 'Microsoft 管理 (Static)': 'Microsoft managed (Static)',
  '一般': 'Current', '預覽': 'Preview', '已淘汰': 'Deprecated', '已指派（含經 Initiative）': 'Assigned (directly or via initiative)', '未指派': 'Not assigned',
  '強制執行': 'Enforced', '不強制 (DoNotEnforce)': 'Not enforced (DoNotEnforce)', '管理群組': 'Management group', '訂閱': 'Subscription', '資源群組或資源': 'Resource group or resource',
  '已到期': 'Expired', '30 天內到期': 'Expires within 30 days', '30 天後到期': 'Expires later', '無到期日': 'No expiry',
  '無法判定': 'Unknown', '依運算式': 'By expression', '（未標示）': '(not set)', 'Initiative（依成員）': 'Initiative (per member)',

  // Changes
  '版本差異比對': 'Compare versions', '匯出差異 JSON': 'Export changes (JSON)',
  '「全部訂閱」比較兩個擷取時間點：每個訂閱跟自己的舊版本比，同一筆上層指派的變更只列一次，之前沒有任何訂閱看過的物件列為新增（指本工具第一次看到，不一定是 Azure 上剛建立）。「單一範圍」用來比對手動擷取的特定範圍，只能選相同範圍與模式的版本。': '"All subscriptions" compares two capture times: each subscription against its own earlier version, a shared inherited change listed once, and objects no subscription had before listed as added (first seen by this tool, not necessarily just created). "Single scope" compares a manually captured scope with versions of the same scope and mode.',
  '比對範圍': 'Compare', '全部訂閱（系統預設）': 'All subscriptions (default)', '單一範圍（指定版本）': 'Single scope (pick versions)',
  '基準時間點': 'From', '目標時間點': 'To', '基準版本': 'Base version', '目標版本': 'Target version', '比對版本': 'Compare',
  '變更類型': 'Change type', '名稱、ID 或變更欄位': 'Name, ID or changed field', '建立至少兩個相同範圍的快照後，即可比對。': 'Capture at least two versions of the same scope to compare.',
  '變更對象': 'Object type', 'Policy 指派': 'Policy assignment', '豁免': 'Exemption',
  '優先顯示指派及豁免變更；這是擷取到的設定，不代表實際生效版本、受影響資源或合規狀態。': 'Assignment and exemption changes appear first. Captured settings do not establish the effective version, affected resources or compliance.',
  'Admin 可按需以私人模型解讀指派、豁免、Initiative 與 Definition 變更；單筆解讀在全部訂閱模式使用其中一個有前後快照的範圍。': 'Admins can use the private model to explain assignment, exemption, initiative and definition changes. For an individual change in all-subscriptions mode, one scope with both snapshots is used.',
  '僅名稱或描述欄位有差異；請核對其意義。': 'Only name or description fields differ; review what the changes mean.',
  '僅名稱或描述變更：{n} 筆': 'Name or description only: {n}',
  '另列於清單下方，不計入設定變更或整體 AI 分析。': 'Listed separately below; not counted as configuration changes or included in overall AI analysis.',
  '基準名稱': 'Base name', '目標原文：{name}': 'Original target name: {name}',
  '分析的快照範圍：{scope}；其他範圍可能不同。': 'Snapshot scope analysed: {scope}; other scopes may differ.',
  '目前只有一個擷取時間點；之後設定改變或新增訂閱時就能比較。': 'Only one capture so far; you can compare after something changes or a subscription is added.',
  '請選擇兩個不同版本，基準需早於目標。': 'Pick two different versions, with the base earlier than the target.', '比對版本中': 'Comparing',
  '（涵蓋 {n} 個訂閱 / 範圍）': ' (across {n} subscriptions / scopes)', '{n} 筆無法判定，未計入新增或移除。': '{n} item(s) could not be determined and are not counted as added or removed.',
  '查看不確定項目': 'Show undetermined items', ' 等 {n} 個': ' and others ({n} total)', '、': ', ',
  '基準': 'Base', '目標': 'Target', '（無此欄位）': ' (field absent)', '沒有符合條件的設定差異。': 'No matching configuration changes.',
  '新增': 'Added', '修改': 'Modified', '本次未見': 'Not seen',
  'AI 解讀僅供 Admin 在「單一範圍」中對 Definition 變更按需執行；資料會送到此部署的私人模型。': 'Admins can analyse definition changes on demand in single-scope comparisons; data is sent to this deployment’s private model.',
  'AI 解讀此變更': 'Explain with AI', '正在分析變更…': 'Analysing change…', 'AI 分析失敗。': 'AI analysis failed.',
  '此變更及相關資料過大，無法安全地提交 AI 分析。': 'This change and its related data are too large to submit safely for AI analysis.',
  '不支援的分析語言。': 'Unsupported analysis language.',
  'AI 結果僅供參考，請核對下方證據；不代表實際合規或生效版本。': 'AI output is advisory; check the evidence below. It does not establish compliance or the effective version.',
  '變更摘要': 'Change summary', '可能影響': 'Possible impact', '待確認事項': 'To verify', '分析證據': 'Analysis evidence',
  '比較總覽': 'Comparison overview',
  '新增 {a} · 修改 {m} · 本次未見 {r}': 'Added {a} · Modified {m} · Not seen {r}',
  'AI 分析設定變更': 'Analyse configuration changes with AI',
  '整體 AI 分析不受下方篩選影響，且不包含僅名稱或描述的差異。單筆 Policy 詳情請展開該筆變更。': 'Overall AI analysis ignores the filters below and excludes name- or description-only changes. Expand an individual change for Policy details.',
  'AI 模型目前流量受限，請稍後再試。': 'The AI model is rate limited. Please try again later.',
  '已有整體 AI 分析進行中，請稍後再試。': 'Another overall AI analysis is running. Please try again later.',
  '找不到分析工作，請重新執行。': 'Analysis job not found. Please start it again.',
  '整體 AI 解讀': 'Overall AI analysis',
  '沒有可提交 AI 的變更。': 'No changes could be submitted for AI analysis.',
  '正在分析比較總覽…': 'Analysing the comparison overview…',
  '比較摘要': 'Comparison breakdown',
  '指派': 'Assignments',
  '官方類別': 'Official categories',
  '被豁免指派的官方類別': 'Official categories of exempted assignments',
  '豁免類別': 'Exemption categories',
  '效果': 'Effect',
  '強制模式': 'Enforcement',
  '指派類別': 'Assignment category',
  '到期日': 'Expires',
  '無法判定': 'Undetermined',
  '（未標示）': 'Unspecified',
  '變更類型': 'Change types',
  '新增資源': 'Resource added',
  '移除資源': 'Resource removed',
  '描述文字': 'Name or description',
  '成員': 'Initiative members',
  '規則或模式': 'Rule or evaluation mode',
  '參數值': 'Parameter values',
  '參數設定': 'Parameter settings',
  '治理中繼資料': 'Governance metadata',
  '強制設定': 'Enforcement settings',
  '排除或選取器': 'Exclusions or selectors',
  '範圍設定': 'Scope settings',
  '豁免設定': 'Exemption settings',
  '其他設定': 'Other settings',
  '沒有這類變更。': 'No changes of this type.',
  '另有 {n} 筆，摘要清單未展開；統計仍包含全部設定變更。': '{n} more; details are collapsed, but totals include all configuration changes.',
  '已彙整 {n} 筆設定變更；AI 僅解讀分類統計與代表項目。': 'Summarized {n} configuration changes; AI interprets only category counts and representative examples.',
  '目前沒有可確認的整體影響。': 'No overall impacts can currently be confirmed.',
  'AI 結果僅供參考，請核對下方比較統計與變更清單；不代表實際合規或生效版本。': 'AI output is advisory. Check the comparison totals and change list; it does not establish compliance or effective policy versions.',

  // Risks, history, reviews
  'Definition 與豁免生命週期': 'Definition and exemption lifecycle',
  '只以官方 metadata 標示汰除。失聯與權限不足分列；顯示受影響 assignments（含 initiative 間接引用）。豁免列出已到期或 30 天內到期者。': 'Deprecation comes only from official metadata. Missing and no-access are listed separately, with affected assignments (including via initiatives). Exemptions expired or expiring within 30 days.',
  '分析快照': 'Snapshot to analyse', '分析生命週期風險': 'Analysing lifecycle risks', '證據：{v}': 'Evidence: {v}', '受影響 assignments：{n}': 'Affected assignments: {n}',
  '本次已讀取資料未發現生命週期警示；不代表全租戶無風險。': 'No lifecycle warnings in the data read; this does not mean the whole tenant is risk free.',
  '官方標示汰除': 'Deprecated (official)', '404 本次查不到': '404 not found', '403 無法存取': '403 no access', '豁免已到期': 'Exemption expired', '豁免即將到期': 'Exemption expiring',
  '匯出完整工作區 JSON': 'Export whole workspace (JSON)',
  '每個快照不可透過 API 修改或刪除，並保存 SHA-256。此雜湊可偵測內容異動，不是防竄改簽章。可匯出 JSON 納入您的 Git 或備份流程。': 'Snapshots cannot be changed or deleted through the API and keep a SHA-256. The hash detects changes; it is not a tamper-proof signature. Export JSON into your Git or backup process.',
  '版本': 'Version', 'Scope / 模式': 'Scope / mode', '數量 A / D / I / E': 'Counts A / D / I / E', '匯出': 'Export', '未命名快照': 'Untitled snapshot', '完整性雜湊': 'Integrity hash', '尚無版本紀錄。': 'No versions yet.',
  '治理追蹤': 'Follow-up', '操作稽核歷程': 'Audit log', '記錄快照建立與每次備註變更；不回寫 Azure。最多顯示最近 500 筆。': 'Records snapshot creation and every note change; nothing is written to Azure. Shows the latest 500.',
  '從策略清單的「檢視 / 審查」開始建立紀錄。': 'Start a record with "View / review" in the policy list.', '查詢每筆紀錄對應的策略': 'Looking up the policies', '讀取操作紀錄': 'Loading the audit log', '尚無操作紀錄。': 'No activity yet.',
  '豁免的指派：': 'Exempted assignment: ', '策略定義：': 'Definition: ', '訂閱 / 範圍：': 'Subscription / scope: ',
  '最新版本中找不到這個資源（可能已移除，或目前讀不到該訂閱）。': 'Not found in the latest versions (removed, or that subscription is no longer readable).',
  '未分派負責人': 'No owner', '到期日 {due} · 更新 {updated}': 'Due {due} · Updated {updated}', '資源 ID': 'Resource ID',
  '待審查': 'To review', '審查中': 'In review', '已接受': 'Accepted', '需處置': 'Action required',

  // Dialogs and messages
  '策略詳情': 'Policy details', '關閉': 'Close', '關閉詳情': 'Close details', '負責人': 'Owner', '到期日': 'Due date', '決策與處置備註': 'Decision and follow-up notes', '儲存審查紀錄': 'Save review', '原始 JSON 設定': 'Raw JSON',
  '在背景繼續': 'Continue in background', '關閉通知': 'Dismiss', '載入中': 'Loading', '讀取版本清單': 'Loading versions', '載入失敗：{message}': 'Could not load: {message}',
  '（已 {n} 秒）': ' ({n}s)', '已 {n} 秒': '{n}s elapsed', '{title}中（{elapsed}）': '{title} ({elapsed})', '顯示更多（還有 {n} 筆）': 'Show more ({n} left)',
  '匯出快照': 'Exporting snapshot', '正在準備並下載 JSON，檔案可能有數十 MB。': 'Preparing and downloading JSON; it can be tens of MB.', '已接收 {n} MB': '{n} MB received', '匯出完成，請查看瀏覽器的下載項目。': 'Export complete; check your browser downloads.',
  '正在唯讀讀取 Azure 策略設定，可能需要一分鐘左右。可以在背景繼續，完成時會通知您。': 'Reading Azure Policy (read-only); this can take about a minute. You can continue in the background and will be notified.',
  '版本已保存：{a} assignments、{d} definitions；{w} 項擷取警示。': 'Version saved: {a} assignments, {d} definitions; {w} warning(s).',
  '已載入 {n} 個可讀取訂閱。': 'Loaded {n} subscription(s).', '完整工作區匯出已開始；檔案較大，請看瀏覽器的下載進度。': 'Workspace export started; it is large, see the browser download progress.',
  '審查紀錄已保存（未修改 Azure）。': 'Review saved (Azure unchanged).',
  '登入階段已過期，請重新整理頁面。': 'Your session expired; please refresh.',
  '請求被拒絕 (HTTP 403)：可能是登入服務的防護或權限不足，請重新整理後再試。': 'Request refused (HTTP 403): sign-in protection or missing permission. Refresh and try again.',
  '無法連線，登入階段可能已過期，請重新整理頁面。': 'Cannot connect; your session may have expired. Please refresh.',

  // Messages from the server
  '已有擷取工作執行中，請稍後再試。': 'A capture is already running; try again shortly.', '需要 Policy Desk Admin 角色。': 'The Policy Desk Admin role is required.',
  '來源或 CSRF 驗證失敗。': 'Origin or CSRF check failed.', '請輸入 subscription、resource group 或 management group 的完整 scope ID。': 'Enter a full subscription, resource group or management group scope ID.',
  '只能比對相同 tenant、scope 與擷取模式的快照。': 'Only snapshots with the same tenant, scope and mode can be compared.', '找不到快照。': 'Snapshot not found.',
  '服務發生錯誤，請檢查應用程式紀錄與資料檔案。': 'The service failed; check the application logs and data files.', '請選擇兩個不同時間點，基準需早於目標。': 'Pick two different times, with the earlier one first.',
  '到期日期無效。': 'Invalid due date.', '尚未完成第一次擷取。': 'The first capture has not finished.', '讀不到任何訂閱；請確認受控識別已取得訂閱的唯讀角色。': 'No subscription is readable; check the managed identity has a read role.',
  '無法列出訂閱：': 'Could not list subscriptions: ',

  // Help page
  '使用方式': 'How to use', '您已由 Microsoft Entra 登入；策略資料由系統的 Managed Identity 依排程讀取，不需要任何設定或手動擷取。': 'You are signed in with Microsoft Entra. A managed identity reads policy data on a schedule; no setup or manual capture is needed.',
  '「總覽」看最新數量與最新變更；「版本差異」預設比較全部訂閱的最近兩次擷取，也可自行選擇時間點。': 'Overview shows current counts and the latest changes; Changes compares the last two captures across all subscriptions, or times you choose.',
  'Policy Desk Reader 只能檢視；手動擷取、審查備註與系統設定需要 Policy Desk Admin。': 'Policy Desk Reader can only view; manual capture, review notes and settings need Policy Desk Admin.',
  '人員在 Azure 入口網站這個 web app 的 Access control (IAM) 指派這兩個角色。': 'Assign the two roles to people in this web app\'s Access control (IAM) in the Azure portal.',
  '僅能由私有網路連線，且只有被指派角色的帳號可以使用。僅支援 Azure 公有雲。': 'Reachable from private networks only, and only by accounts with a role. Azure public cloud only.',
  '判讀原則與官方文件': 'Reading the results, and documentation', 'Reader 權限': 'Reader permissions',
  'Deprecated 不等於已刪除；404 只代表當次查不到，不宣稱永久汰除。403 為無法存取。Definition body 是擷取時 GET 回傳內容，assignment 的 definitionVersion 保留但不計算實際解析版本。這是設定差異追蹤，不是即時合規評估。': 'Deprecated is not deleted; 404 only means not found at that time, and 403 means no access. Definition bodies are what GET returned at capture time; an assignment\'s definitionVersion is kept but not resolved. This tracks configuration changes, not live compliance.',
  'Policy Desk · 擷取不具跨 API 交易一致性 · 匯出檔案含組織內部資訊，請妥善保管': 'Policy Desk · Captures are not transactionally consistent across APIs · Exports contain internal information; keep them safe'
};

const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
let language = read('lang') === 'zh' ? 'zh' : 'en';
export const getLanguage = () => language;
export const locale = () => language === 'en' ? 'en-US' : 'zh-TW';
export function setLanguage(value) {
  language = value;
  try { localStorage.setItem('lang', value); } catch {}
}
export function t(text, params) {
  let result = text;
  if (language === 'en') {
    const prefix = '無法列出訂閱：';
    result = EN[text] ?? (String(text).startsWith(prefix) ? EN[prefix] + text.slice(prefix.length) : text);
  }
  for (const [name, value] of Object.entries(params ?? {})) result = result.replaceAll(`{${name}}`, () => value);
  return result;
}

// Translates the fixed markup in place, remembering the Chinese so it can be switched back.
const originals = new WeakMap();
export function translatePage(root = document.body) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    if (!originals.has(node) && !Object.hasOwn(EN, node.nodeValue.trim())) continue;
    if (!originals.has(node)) originals.set(node, node.nodeValue);
    const source = originals.get(node);
    node.nodeValue = source.replace(source.trim(), () => t(source.trim()));
  }
  for (const attribute of ['placeholder', 'aria-label']) for (const element of root.querySelectorAll(`[${attribute}]`)) {
    const stored = `data-zh-${attribute}`, source = element.getAttribute(stored) ?? element.getAttribute(attribute);
    if (!Object.hasOwn(EN, source)) continue;
    element.setAttribute(stored, source);
    element.setAttribute(attribute, t(source));
  }
  document.documentElement.lang = language === 'en' ? 'en' : 'zh-Hant';
  document.title = t('Policy Desk｜策略版本管理工作台');
  document.documentElement.classList.remove('translating');
}
