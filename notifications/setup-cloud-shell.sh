#!/usr/bin/env bash
# Run as the project owner in Google Cloud Shell. Order data is never written.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
project=chuanchuanxiang-order
reader=ccx-notice-reader
principal="$reader@$project.iam.gserviceaccount.com"
export CLOUDFLARE_ACCOUNT_ID=8c8dcfa5777e7358fd1532f4e3447491
export WRANGLER_SEND_METRICS=false
tempdir=$(mktemp -d)
logged_in=false
cleanup(){
  if [[ $logged_in == true ]]; then "${wrangler[@]}" logout >/dev/null 2>&1 || true; fi
  rm -rf -- "$tempdir"
}
trap cleanup EXIT
export CLOUDSDK_CONFIG="${CLOUDSDK_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/gcloud}"
export XDG_CONFIG_HOME="$tempdir/config"
wrangler=(npx --yes wrangler@4.172.1)
command -v gcloud >/dev/null
gcloud projects describe "$project" --format='value(projectId)' | grep -Fx "$project" >/dev/null
npm ci --ignore-scripts
npm test
"${wrangler[@]}" deploy --dry-run --outdir="$tempdir/build"
"${wrangler[@]}" login --device --browser=false --scopes account:read workers_scripts:write
logged_in=true
"${wrangler[@]}" secret list --format json >"$tempdir/existing.json"
has_secret(){ node -e 'const a=require(process.argv[1]);process.exit(a.some(s=>s.name===process.argv[2])?0:1)' "$tempdir/existing.json" "$1"; }
if ! has_secret FIRESTORE_READER; then
  if ! gcloud iam service-accounts describe "$principal" --project="$project" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$reader" --project="$project" --display-name='川川香定稿通知只读'
  fi
  gcloud projects get-iam-policy "$project" --format=json > "$tempdir/policy.json"
  node -e 'const bindings=require(process.argv[1]).bindings||[];if(bindings.some(b=>b.role!=="roles/datastore.viewer" && b.members.includes("serviceAccount:"+process.argv[2])))throw Error("Notification account has unexpected project roles")' "$tempdir/policy.json" "$principal"
  gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$principal" --role=roles/datastore.viewer --condition=None >/dev/null
  gcloud iam service-accounts keys create "$tempdir/reader.json" --iam-account="$principal" --project="$project"
fi
node --input-type=module - "$tempdir" <<'JS'
import fs from 'node:fs';
import {createECDH} from 'node:crypto';
const dir=process.argv[2], names=new Set(JSON.parse(fs.readFileSync(dir+'/existing.json')).map(s=>s.name));
const secrets={};
if(names.has('VAPID_PUBLIC')!==names.has('VAPID_PRIVATE'))throw Error('Incomplete existing push key pair; inspect before changing it.');
if(!names.has('VAPID_PRIVATE')){
 const key=createECDH('prime256v1');key.generateKeys();
 secrets.VAPID_PUBLIC=key.getPublicKey('base64url');
 const raw=key.getPrivateKey();secrets.VAPID_PRIVATE=Buffer.concat([Buffer.alloc(32-raw.length),raw]).toString('base64url');
}
if(!names.has('VAPID_SUBJECT'))secrets.VAPID_SUBJECT='mailto:q414994573@gmail.com';
if(!names.has('FIRESTORE_READER'))secrets.FIRESTORE_READER=fs.readFileSync(dir+'/reader.json','utf8');
if(Object.keys(secrets).length)fs.writeFileSync(dir+'/secrets.json',JSON.stringify(secrets),{mode:0o600});
JS
if [[ -f "$tempdir/secrets.json" ]]; then "${wrangler[@]}" secret bulk "$tempdir/secrets.json"; fi
"${wrangler[@]}" deploy
