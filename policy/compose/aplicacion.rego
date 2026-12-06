package compose

import rego.v1

aplicaciones contains nombre if {
	some nombre, _ in servicios
	regex.match(`^app[0-9]+$`, nombre)
}

deny contains msg if {
	some nombre in aplicaciones
	not servicios[nombre].read_only
	msg := sprintf("La instancia %v debe tener el sistema de archivos en solo lectura", [nombre])
}

deny contains msg if {
	some nombre in aplicaciones
	not "ALL" in servicios[nombre].cap_drop
	msg := sprintf("La instancia %v debe eliminar todas las capabilities", [nombre])
}

deny contains msg if {
	some nombre in aplicaciones
	not "no-new-privileges:true" in servicios[nombre].security_opt
	msg := sprintf("La instancia %v debe activar no-new-privileges", [nombre])
}

deny contains msg if {
	some nombre in aplicaciones
	not servicios[nombre].deploy.resources.limits.memory
	msg := sprintf("La instancia %v debe limitar la memoria", [nombre])
}

deny contains msg if {
	some nombre in aplicaciones
	some clave, _ in servicios[nombre].environment
	regex.match(`(?i)(password|passwd|api_key|_token$)`, clave)
	msg := sprintf("La instancia %v no puede recibir secretos por variables de entorno: %v", [nombre, clave])
}
