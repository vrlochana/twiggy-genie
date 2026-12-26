$api = "http://localhost:4000/api"

function NewUser($diet, $allergens, $city, $budget) {
  $t = Invoke-RestMethod -Method Post "$api/eval/token" -ContentType "application/json" -Body (@{ diet=$diet; allergens=$allergens; city=$city; budget=$budget } | ConvertTo-Json)
  @{ Authorization = "Bearer $($t.token)" }
}

function Chat($hdr, $text) {
  Invoke-RestMethod -Method Post "$api/chat" -Headers $hdr -ContentType "application/json" -Body (@{ message=$text } | ConvertTo-Json) -TimeoutSec 120
}