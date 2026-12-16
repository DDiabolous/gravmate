#!/bin/bash
set -euo pipefail
umask 077
name="GravMate Local Code Signing"
if security find-certificate -c "$name" >/dev/null 2>&1; then
  echo "已存在 ${name}，保留原证书。"
  exit 0
fi

tmp="$(mktemp -d)"
trap 'for file in "$tmp"/*; do if [[ -f "$file" ]]; then unlink "$file"; fi; done; rmdir "$tmp"' EXIT
cat > "$tmp/cert.conf" <<CONF
[req]
distinguished_name = dn
prompt = no
x509_extensions = signing
[dn]
CN = $name
[signing]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CONF
export P12_PASSWORD="$(openssl rand -hex 32)"
openssl req -new -x509 -newkey rsa:3072 -sha256 -days 3650 -config "$tmp/cert.conf" \
  -keyout "$tmp/key.pem" -passout env:P12_PASSWORD -out "$tmp/cert.pem"
# Use PKCS#12 algorithms supported by macOS Security.framework.
openssl pkcs12 -export -name "$name" -inkey "$tmp/key.pem" -in "$tmp/cert.pem" \
  -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 \
  -passin env:P12_PASSWORD -passout env:P12_PASSWORD -out "$tmp/local.p12"
security import "$tmp/local.p12" -k "$HOME/Library/Keychains/login.keychain-db" \
  -P "$P12_PASSWORD" -T /usr/bin/codesign
