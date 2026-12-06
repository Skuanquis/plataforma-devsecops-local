#!/bin/sh
set -eu

KIBANA="http://kibana:5601"

until curl -fs "$KIBANA/api/status" | grep -q '"level":"available"'; do
  echo "Esperando a Kibana..."
  sleep 3
done

curl -fs -X POST "$KIBANA/api/data_views/data_view" \
  -H "kbn-xsrf: true" \
  -H "Content-Type: application/json" \
  -d '{
    "override": true,
    "data_view": {
      "id": "plataforma-logs",
      "title": "plataforma-logs-*",
      "name": "Logs de la plataforma",
      "timeFieldName": "@timestamp"
    }
  }' > /dev/null

curl -fs -X POST "$KIBANA/api/kibana/settings/defaultIndex" \
  -H "kbn-xsrf: true" \
  -H "Content-Type: application/json" \
  -d '{"value": "plataforma-logs", "force": true}' > /dev/null

curl -fs -X POST "$KIBANA/api/saved_objects/search/errores-plataforma?overwrite=true" \
  -H "kbn-xsrf: true" \
  -H "Content-Type: application/json" \
  -d '{
    "attributes": {
      "title": "Errores y advertencias",
      "columns": ["contenedor", "level", "message", "trace_id"],
      "sort": [["@timestamp", "desc"]],
      "kibanaSavedObjectMeta": {
        "searchSourceJSON": "{\"query\":{\"query\":\"level : (error or warn or fatal)\",\"language\":\"kuery\"},\"filter\":[],\"indexRefName\":\"kibanaSavedObjectMeta.searchSourceJSON.index\"}"
      }
    },
    "references": [
      {
        "name": "kibanaSavedObjectMeta.searchSourceJSON.index",
        "type": "index-pattern",
        "id": "plataforma-logs"
      }
    ]
  }' > /dev/null

echo "Data view y búsqueda guardada creados en Kibana"
