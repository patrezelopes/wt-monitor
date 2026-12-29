FROM python:3.12-alpine
RUN apk add --no-cache git
WORKDIR /app
COPY . /app/office
# Qualquer usuário: rode com --user "$(id -u):$(id -g)" para ler os seus arquivos.
ENV PYTHONDONTWRITEBYTECODE=1 HOME=/tmp WT_OFFICE_BIND=0.0.0.0 WT_OFFICE_TOKEN_FILE=/data/office-token
EXPOSE 8770
CMD ["python3", "-m", "office"]
