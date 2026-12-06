package main

import rego.v1

instructions contains instruction if {
	walk(input, [_, instruction])
	is_object(instruction)
	instruction.Cmd
}

comandos(nombre) := [instruction |
	some instruction in instructions
	lower(instruction.Cmd) == nombre
]

etapas contains lower(instruction.Value[2]) if {
	some instruction in comandos("from")
	count(instruction.Value) == 3
}
