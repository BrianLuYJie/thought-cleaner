#!/usr/bin/env bash
set -euo pipefail

if ! command -v openssl >/dev/null 2>&1; then
  echo "需要安装 openssl 后再运行此脚本。" >&2
  exit 1
fi

lan_ip="$(ipconfig getifaddr en0 2>/dev/null || true)"
if [ -z "$lan_ip" ]; then
  echo "无法识别 Wi-Fi IP。请连接 Wi-Fi 后重试，或手动修改脚本中的 lan_ip。" >&2
  exit 1
fi

mkdir -p certs
chmod 700 certs

openssl genrsa -out certs/local-ca-key.pem 2048
openssl req -x509 -new -nodes -key certs/local-ca-key.pem -sha256 -days 3650 \
  -out certs/local-ca.pem -subj "/CN=Thought Cleaner Local Dev CA"
openssl genrsa -out certs/lan-key.pem 2048
openssl req -new -key certs/lan-key.pem -out certs/lan.csr \
  -subj "/CN=$lan_ip" -addext "subjectAltName=IP:$lan_ip,DNS:localhost"
openssl x509 -req -in certs/lan.csr -CA certs/local-ca.pem -CAkey certs/local-ca-key.pem \
  -CAcreateserial -out certs/lan-cert.pem -days 825 -sha256 \
  -extfile <(printf "subjectAltName=IP:%s,DNS:localhost\n" "$lan_ip")
rm certs/lan.csr certs/local-ca.srl
chmod 600 certs/*-key.pem

echo "已生成本地 HTTPS 证书。"
echo "请将 certs/local-ca.pem 安装并信任到测试手机。"
echo "手机访问地址：https://$lan_ip:4173"
