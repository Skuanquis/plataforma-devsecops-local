package compose

import rego.v1

servicios := input.services

deny contains msg if {
	some nombre, servicio in servicios
	servicio.privileged == true
	msg := sprintf("El servicio %v no puede ejecutarse en modo privilegiado", [nombre])
}

deny contains msg if {
	some nombre, servicio in servicios
	imagen := servicio.image
	not contains(imagen, "${")
	not regex.match(`:[^:/]+$`, imagen)
	msg := sprintf("El servicio %v debe usar una imagen con versión fija: %v", [nombre, imagen])
}

deny contains msg if {
	some nombre, servicio in servicios
	endswith(servicio.image, ":latest")
	msg := sprintf("El servicio %v no puede usar el tag latest", [nombre])
}

deny contains msg if {
	some nombre, servicio in servicios
	not endswith(nombre, "-init")
	not servicio.restart
	msg := sprintf("El servicio %v debe definir una política de reinicio", [nombre])
}

deny contains msg if {
	some nombre, servicio in servicios
	some volumen in servicio.volumes
	startswith(volumen, "/var/run/docker.sock")
	not endswith(volumen, ":ro")
	msg := sprintf("El servicio %v debe montar docker.sock en solo lectura", [nombre])
}

deny contains msg if {
	some nombre, servicio in servicios
	nombre != "balanceador"
	some puerto in servicio.ports
	not startswith(puerto, "127.0.0.1:")
	msg := sprintf("El servicio %v solo puede publicar puertos en 127.0.0.1: %v", [nombre, puerto])
}
