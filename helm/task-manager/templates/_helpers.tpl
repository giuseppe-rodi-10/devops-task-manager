{{/*
Nome base usato per gli oggetti del chart.
*/}}
{{- define "task-manager.fullname" -}}
{{- .Release.Name }}-{{ .Chart.Name }}
{{- end }}

{{/*
Label comuni, convenzione app.kubernetes.io/* (Helm best practices).
*/}}
{{- define "task-manager.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end }}
