package handlers

import (
	"errors"
	"io"
	"net/http"
	"os"

	"github.com/google/uuid"

	"real-time-forum/media"
)

type uploadError struct {
	status int
	msg    string
}

func saveImage(w http.ResponseWriter, r *http.Request, field string) (string, *uploadError) {
	r.Body = http.MaxBytesReader(w, r.Body, media.MaxSize+(1<<20))

	if err := r.ParseMultipartForm(8 << 20); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return "", &uploadError{http.StatusRequestEntityTooLarge, "image is too large (max 5 MB)"}
		}
		return "", &uploadError{http.StatusBadRequest, "invalid upload"}
	}
	defer r.MultipartForm.RemoveAll() 

	file, _, err := r.FormFile(field)
	if err != nil {
		return "", &uploadError{http.StatusBadRequest, "no image provided"}
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, media.MaxSize+1))
	if err != nil {
		return "", &uploadError{http.StatusBadRequest, "could not read image"}
	}
	if len(data) == 0 {
		return "", &uploadError{http.StatusBadRequest, "empty file"}
	}
	if len(data) > media.MaxSize {
		return "", &uploadError{http.StatusRequestEntityTooLarge, "image is too large (max 5 MB)"}
	}

	ext, ok := media.ExtensionFor(http.DetectContentType(data))
	if !ok {
		return "", &uploadError{http.StatusUnsupportedMediaType, "only JPEG, PNG, GIF or WebP images are allowed"}
	}

	name := uuid.NewString() + ext
	if err := os.WriteFile(media.Path(name), data, 0o644); err != nil {
		return "", &uploadError{http.StatusInternalServerError, "could not save image"}
	}
	return name, nil
}


func Upload(w http.ResponseWriter, r *http.Request) {
	name, upErr := saveImage(w, r, "image")
	if upErr != nil {
		writeError(w, upErr.status, upErr.msg)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"url": media.URL(name)})
}


func ServeUpload(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if !media.Exists(name) { 
		writeError(w, http.StatusNotFound, "not found")
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeFile(w, r, media.Path(name))
}
