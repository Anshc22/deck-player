; Keep the torrent edition's install folder and profile stable while its
; executable uses the distinct Deck-Torrents-<arch>.exe filename.
!undef APP_FILENAME
!define APP_FILENAME "Deck Torrents"
; Never remove the standard edition's profile when uninstalling this edition.
!ifdef APP_PRODUCT_FILENAME
  !undef APP_PRODUCT_FILENAME
!endif
