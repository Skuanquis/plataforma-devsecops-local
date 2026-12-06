package main

import rego.v1

usuarios_root := {"root", "0"}

deny contains "El Dockerfile debe declarar un USER distinto de root" if {
	count(comandos("user")) == 0
}

deny contains msg if {
	usuarios := comandos("user")
	count(usuarios) > 0
	ultimo := usuarios[count(usuarios) - 1]
	usuario := split(lower(ultimo.Value[0]), ":")[0]
	usuario in usuarios_root
	msg := sprintf("El contenedor no puede ejecutarse como root (USER %v)", [ultimo.Value[0]])
}

deny contains "El Dockerfile debe definir un HEALTHCHECK" if {
	count(comandos("healthcheck")) == 0
}

deny contains msg if {
	some instruction in comandos("run")
	comando := lower(concat(" ", instruction.Value))
	contains(comando, "curl")
	contains(comando, "| sh")
	msg := "No se permite ejecutar scripts descargados con curl | sh"
}
