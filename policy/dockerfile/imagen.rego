package main

import rego.v1

deny contains "El Dockerfile debe usar multistage (al menos dos FROM)" if {
	count(comandos("from")) < 2
}

deny contains msg if {
	some instruction in comandos("from")
	imagen := lower(instruction.Value[0])
	not imagen in etapas
	endswith(imagen, ":latest")
	msg := sprintf("No se permite el tag latest en FROM: %v", [imagen])
}

deny contains msg if {
	some instruction in comandos("from")
	imagen := lower(instruction.Value[0])
	not imagen in etapas
	not contains(imagen, ":")
	msg := sprintf("La imagen base debe tener una versión fija: %v", [imagen])
}

deny contains msg if {
	some instruction in comandos("add")
	msg := sprintf("Usar COPY en lugar de ADD: %v", [concat(" ", instruction.Value)])
}

deny contains msg if {
	some instruction in comandos("expose")
	some puerto in instruction.Value
	puerto != "3000"
	msg := sprintf("El puerto %v no está permitido, solo se expone 3000", [puerto])
}
