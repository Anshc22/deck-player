; Keep existing Deck installations and their profile in the same location
; while the executable uses the distinct Deck-Standard-<arch>.exe filename.
!undef APP_FILENAME
!define APP_FILENAME "Deck"
!ifdef APP_PRODUCT_FILENAME
  !undef APP_PRODUCT_FILENAME
!endif
