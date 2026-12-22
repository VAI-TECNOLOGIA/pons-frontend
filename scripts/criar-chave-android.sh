#!/bin/bash
# Cria a chave de envio NOVA do app Android (Pons CRM). A anterior ficou em outra máquina.
# Quem roda é o Elison: a senha é digitada aqui, escondida, e fica só neste Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
DESTINO="${PONS_CHAVES:-$HOME/Documents/VAI-Chaves/Grupo-Pons}"
export JAVA_HOME="${JAVA_HOME:-$(ls -d /opt/homebrew/Cellar/openjdk@21/*/libexec/openjdk.jdk/Contents/Home | tail -1)}"
CHAVE="$DESTINO/grupo-pons-upload.jks"
[ -e "$CHAVE" ] && { echo "Já existe uma chave em $CHAVE. Nada foi feito."; exit 1; }
mkdir -p "$DESTINO"; chmod 700 "$DESTINO"; umask 077
read -rsp "Crie a senha da chave (só letras e números, 8 ou mais): " S1; echo
read -rsp "Repita a senha: " S2; echo
[ "$S1" = "$S2" ] || { echo "As senhas não são iguais. Nada foi feito."; exit 1; }
[[ "$S1" =~ ^[A-Za-z0-9]{8,}$ ]] || { echo "Use só letras e números, 8 ou mais. Nada foi feito."; exit 1; }
export SENHA_CHAVE="$S1"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$CHAVE" -storetype PKCS12 -alias upload \
  -keyalg RSA -keysize 4096 -validity 10950 -storepass:env SENHA_CHAVE \
  -dname "CN=Grupo Pons, O=Vai Tecnologia LTDA, C=BR"
"$JAVA_HOME/bin/keytool" -exportcert -rfc -keystore "$CHAVE" -alias upload \
  -storepass:env SENHA_CHAVE -file "$DESTINO/certificado-para-o-google.pem"
printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=upload\nkeyPassword=%s\n' "$CHAVE" "$S1" "$S1" > "$DESTINO/key.properties"
cp "$DESTINO/key.properties" android/key.properties
unset SENHA_CHAVE S1 S2
echo "Pronto. Chave criada em $DESTINO. Pode avisar na conversa."
