// Smallest Go web service FBNEX can run: listen on the port in PORT.
package main

import (
	"net/http"
	"os"
)

func main() {
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("fbnex-example-go")) })
	http.ListenAndServe(":"+os.Getenv("PORT"), nil)
}
