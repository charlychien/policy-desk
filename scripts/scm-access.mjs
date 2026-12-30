// Opens only the SCM (deployment) site to this machine's IP while deploying, then closes it.
// Opt-in: does nothing unless ALLOW_TEMPORARY_SCM_ACCESS=true. The web app itself stays unreachable from public networks.
// Not registered as an azd hook: run "open" before and "close" after azd deploy (see README).
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RULE = 'azd-deployer';

export async function scmAccess(action, env, {
  exec = command => execSync(command, { stdio: 'inherit' }),
  lookupIp = async () => (await (await fetch('https://api.ipify.org')).text()).trim(),
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
  log = console.log
} = {}) {
  const { ALLOW_TEMPORARY_SCM_ACCESS, AZURE_SUBSCRIPTION_ID, AZURE_RESOURCE_GROUP, WEB_APP_NAME, DEPLOYER_IP } = env;
  if (!['open', 'close'].includes(action)) throw new Error('Usage: node scripts/scm-access.mjs open|close');
  if (ALLOW_TEMPORARY_SCM_ACCESS?.toLowerCase() !== 'true') {
    log('Nothing to do: ALLOW_TEMPORARY_SCM_ACCESS is not true.');
    return;
  }
  for (const value of [AZURE_SUBSCRIPTION_ID, AZURE_RESOURCE_GROUP, WEB_APP_NAME]) {
    if (!/^[\w.()-]+$/.test(value ?? '')) throw new Error('AZURE_SUBSCRIPTION_ID, AZURE_RESOURCE_GROUP or WEB_APP_NAME is missing or invalid.');
  }

  const az = command => exec(`az ${command} -g "${AZURE_RESOURCE_GROUP}" -n "${WEB_APP_NAME}" --subscription "${AZURE_SUBSCRIPTION_ID}" --only-show-errors --output none`);
  const removeRule = () => {
    try { az(`webapp config access-restriction remove --scm-site true --rule-name ${RULE}`); }
    catch { log('No temporary SCM rule to remove.'); }
  };
  // Disables public access first, so a failure while removing the rule cannot leave the site reachable.
  const close = () => {
    az('webapp update --set publicNetworkAccess=Disabled');
    removeRule();
    log('Public network access is disabled again.');
  };
  if (action === 'close') return close();

  const ip = DEPLOYER_IP || await lookupIp();
  if (!/^(\d{1,3}\.){3}\d{1,3}(\/(2[4-9]|3[0-2]))?$/.test(ip)) throw new Error('Set DEPLOYER_IP to an IPv4 address or a CIDR of /24 or smaller.');
  removeRule();
  az(`webapp config access-restriction add --scm-site true --rule-name ${RULE} --action Allow --priority 100 --ip-address ${ip.includes('/') ? ip : `${ip}/32`}`);
  try {
    az('webapp update --set publicNetworkAccess=Enabled');
  } catch (error) {
    close();
    throw error;
  }
  log(`SCM site temporarily allows ${ip}. Run "node scripts/scm-access.mjs close" after deploying, also when the deployment fails.`);
  await wait(60000);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await scmAccess(process.argv[2], process.env);
