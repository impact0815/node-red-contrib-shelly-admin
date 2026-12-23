## TLS-Flottenstatus im Dashboard

Mit **TLS-Status aller Geräte neu prüfen** startest du eine rein lesende Prüfung. Sie stellt keine Zertifikate aus, lädt nichts auf die Geräte und erfordert keine Wartungsfreigabe. Die Statuszeile zeigt, wann zuletzt geprüft wurde und für wie viele Geräte ein Ergebnis vorliegt.

![TLS-Flottenübersicht mit letzter Prüfung, aktivem Prüfbutton und anklickbaren Ergebniszählern](images/tls-fleet-status-1.1.0.png)

*Originalansicht, auf die Übersicht zugeschnitten. Geräte- und Zertifikatsdetails sind nicht abgebildet.*

Klicke auf einen Zähler, um die Geräteliste zu filtern. Die Zähler können sich überschneiden: **DNS-Gate** markiert ein Hindernis für den Rollout und ist kein eigener HTTPS-Status. Prüfe bei einem DNS-Gate-Hinweis, ob der erzeugte DNS-Name auf die im Inventar angezeigte IP-Adresse auflöst. Für das Vorbereiten oder Ausrollen von Zertifikaten bleibt die Wartungsfreigabe erforderlich.
