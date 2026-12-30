[CmdletBinding()]
param([string]$Configuration = 'Debug')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$api = Join-Path $root 'WebAPI'
$directory = Join-Path ([IO.Path]::GetTempPath()) ("EasyVetClinic-clinical-" + [Guid]::NewGuid())
$database = Join-Path $directory 'clinical.db'
$processes = [Collections.Generic.List[Diagnostics.Process]]::new()
$script:checks = 0

function Start-ClinicalApi([string]$identity, [string]$email) {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    $listener.Start(); $port = $listener.LocalEndpoint.Port; $listener.Stop()
    $url = "http://127.0.0.1:$port"
    $start = [Diagnostics.ProcessStartInfo]::new('dotnet')
    $start.ArgumentList.Add((Join-Path $api "bin\$Configuration\net10.0\WebAPI.dll"))
    $start.WorkingDirectory = $api
    $start.UseShellExecute = $false
    $start.Environment['ASPNETCORE_ENVIRONMENT'] = 'Development'
    $start.Environment['ASPNETCORE_URLS'] = $url
    $start.Environment['ConnectionStrings__ClinicDatabase'] = "Data Source=$database"
    $start.Environment['Database__Provider'] = 'Sqlite'
    $start.Environment['PatientStorage__Directory'] = Join-Path $directory 'attachments'
    $start.Environment['PatientStorage__ContainerUri'] = ''
    $start.Environment['PlatformAdministration__OwnerObjectId'] = 'owner'
    $start.Environment['DevelopmentIdentity__ObjectId'] = $identity
    $start.Environment['DevelopmentIdentity__DisplayName'] = $identity
    $start.Environment['DevelopmentIdentity__Email'] = $email
    $start.Environment['Logging__LogLevel__Default'] = 'Warning'
    $start.Environment['ApplicationInsights__DisableTelemetry'] = 'true'
    $start.Environment['ApplicationInsights__ConnectionString'] = ''
    $start.Environment['APPLICATIONINSIGHTS_CONNECTION_STRING'] = ''
    $start.Environment['APPINSIGHTS_CONNECTION_STRING'] = ''
    $start.Environment['WhatsApp__Mode'] = 'Simulated'
    $start.Environment['WhatsApp__AppSecret'] = 'local-test-webhook-secret'
    $start.Environment['WhatsApp__VerifyToken'] = 'local-test-verification'
    $process = [Diagnostics.Process]::Start($start)
    $processes.Add($process)
    $deadline = [DateTime]::UtcNow.AddSeconds(40)
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($process.HasExited) { throw "API exited for $identity." }
        try {
            if ((Invoke-WebRequest "$url/health" -TimeoutSec 1 -SkipHttpErrorCheck).StatusCode -eq 200) { return $url }
        } catch [Net.Http.HttpRequestException] { } catch [Threading.Tasks.TaskCanceledException] { }
        Start-Sleep -Milliseconds 200
    }
    throw "API did not become ready for $identity."
}

function Request([string]$base, [string]$path, [string]$method = 'GET', [object]$body = $null, [int]$status = 200, [string]$clinic = '') {
    $arguments = @{ Uri = "$base/api/$path"; Method = $method; SkipHttpErrorCheck = $true; TimeoutSec = 15; Headers = @{} }
    if ($clinic) { $arguments.Headers['X-EasyVet-Clinic-Id'] = $clinic }
    if ($null -ne $body) { $arguments.ContentType = 'application/json'; $arguments.Body = ConvertTo-Json $body -Depth 20 }
    $response = Invoke-WebRequest @arguments
    $content = if ($response.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($response.Content) } else { [string]$response.Content }
    if ($response.StatusCode -ne $status) { throw "$method $path expected $status, got $($response.StatusCode): $content" }
    $script:checks++
    if ($content -and $response.Headers['Content-Type'] -match 'json') { return ConvertFrom-Json $content }
}

function Check([bool]$condition, [string]$message) {
    if (!$condition) { throw $message }
    $script:checks++
}

try {
    & dotnet run --project (Join-Path $PSScriptRoot 'CommunicationCheck') --configuration $Configuration
    if ($LASTEXITCODE -ne 0) { throw 'Communication verification failed.' }
    New-Item -ItemType Directory -Path $directory | Out-Null
    $owner = Start-ClinicalApi 'owner' 'owner@example.test'
    $profile = @{ name = 'Clinical test'; address = ''; logoUrl = '' }
    $clinic = Request $owner 'onboarding/clinic' 'POST' $profile 201
    $vet = Start-ClinicalApi 'vet' 'vet@example.test'
    $staff = Start-ClinicalApi 'staff' 'staff@example.test'
    $admin = Start-ClinicalApi 'admin' 'admin@example.test'
    foreach ($member in @(@{ base = $vet; email = 'vet@example.test'; role = 'Veterinarian' }, @{ base = $staff; email = 'staff@example.test'; role = 'Staff' }, @{ base = $admin; email = 'admin@example.test'; role = 'ClinicAdmin' })) {
        $invite = Request $owner 'clinic/invitations' 'POST' @{ email = $member.email; role = $member.role } 200 $clinic.id
        $null = Request $member.base 'invitations/accept' 'POST' @{ token = $invite.token }
        $identity = Request $member.base 'me'
        $null = Request $owner "clinic/invitations/$($invite.invitation.id)/approve" 'POST' @{ applicantObjectId = $identity.objectId } 204 $clinic.id
    }
    $profile.timeZoneId = 'America/Mexico_City'
    $savedProfile = Request $owner 'clinic' 'PUT' $profile 200 $clinic.id
    Check ($savedProfile.language -eq 'en') 'Existing clinics must default to English.'
    Check ($savedProfile.theme -eq 'forest') 'New clinics must receive the default theme.'
    Check ($savedProfile.defaultCountry -eq 'MX' -and $savedProfile.addressCountry -eq 'MX') 'New clinics must default to Mexico.'
    Check ($savedProfile.addressLocality -eq '') 'New clinics must not invent a locality.'
    $profile.defaultCountry = 'CA'
    $profile.addressCountry = 'US'; $profile.addressNeighborhood = 'North district'
    $profile.addressState = 'California'; $profile.addressPostalCode = '90210'
    $profile.addressLocality = '  Example municipality  '
    $addressProfile = Request $admin 'clinic' 'PUT' $profile
    Check ($addressProfile.defaultCountry -eq 'CA' -and $addressProfile.addressCountry -eq 'US' -and
        $addressProfile.addressNeighborhood -eq 'North district' -and $addressProfile.addressState -eq 'California' -and
        $addressProfile.addressPostalCode -eq '90210') 'Clinic address and default country must save independently.'
    Check ($addressProfile.addressLocality -eq 'Example municipality') 'Trim and persist the clinic locality.'
    $reloadedAddress = Request $staff 'clinic'
    Check ($reloadedAddress.addressLocality -eq 'Example municipality') 'All clinic members must read the saved locality.'
    $profile.addressLocality = 'x' * 201
    $null = Request $admin 'clinic' 'PUT' $profile 400
    $profile.Remove('addressLocality')
    $legacyAddress = Request $admin 'clinic' 'PUT' $profile
    Check ($legacyAddress.addressLocality -eq 'Example municipality') 'Omitted locality must preserve the saved value for older clients.'
    $profile.addressLocality = ''
    $clearedAddress = Request $admin 'clinic' 'PUT' $profile
    Check ($clearedAddress.addressLocality -eq '') 'An explicitly empty locality must clear the saved value.'
    $profile.addressLocality = 'Example municipality'
    $profile.defaultCountry = 'ZZ'
    $null = Request $admin 'clinic' 'PUT' $profile 400
    $profile.defaultCountry = 'CA'
    $profile.description = '  Veterinary Hospital  '
    $named = Request $admin 'clinic' 'PUT' $profile
    Check ($named.description -eq 'Veterinary Hospital') 'Trim the optional document heading.'
    $profile.description = 'x' * 251
    $null = Request $admin 'clinic' 'PUT' $profile 400
    $profile.Remove('description')
    foreach ($theme in @('rose', 'forest', 'ocean', 'lavender', 'terracotta')) {
        $profile.theme = $theme
        $themed = Request $admin 'clinic' 'PUT' $profile
        Check ($themed.theme -eq $theme) 'Clinic administrators can select each theme.'
    }
    $profile.theme = 'unsupported'
    $null = Request $admin 'clinic' 'PUT' $profile 400
    $profile.Remove('theme')
    $profile.language = 'es'
    $savedLanguage = Request $owner 'clinic' 'PUT' $profile 200 $clinic.id
    Check ($savedLanguage.language -eq 'es') 'Clinic language must be saved.'
    $staffProfile = Request $staff 'clinic'
    Check ($staffProfile.language -eq 'es') 'All clinic members must receive the same language.'
    Check ($staffProfile.theme -eq 'terracotta') 'Invalid or omitted themes must preserve the clinic-wide selection.'
    Check ($staffProfile.description -eq 'Veterinary Hospital') 'Omitted descriptions must preserve the shared heading.'
    $profile.description = ''
    $cleared = Request $admin 'clinic' 'PUT' $profile
    Check ([string]::IsNullOrEmpty($cleared.description)) 'An empty description must remove the heading.'
    $null = Request $staff 'clinic' 'PUT' $profile 403
    $profile.language = 'fr'
    $null = Request $owner 'clinic' 'PUT' $profile 400 $clinic.id
    $persistedProfile = Request $owner 'clinic' 'GET' $null 200 $clinic.id
    Check ($persistedProfile.language -eq 'es') 'Invalid languages must not overwrite the saved preference.'
    $profile.Remove('language')
    $preservedLanguage = Request $owner 'clinic' 'PUT' $profile 200 $clinic.id
    Check ($preservedLanguage.language -eq 'es') 'Updates without language must preserve the preference.'
    $profile.language = 'en'
    $null = Request $owner 'clinic' 'PUT' $profile 200 $clinic.id
    Check ($savedProfile.name -eq 'Clinical test' -and $savedProfile.timeZoneId -eq 'America/Mexico_City') 'Clinic settings must save without clinic-wide clinician credentials.'
    Check ($null -eq $savedProfile.PSObject.Properties['veterinarianName'] -and
        $null -eq $savedProfile.PSObject.Properties['veterinarianTitles'] -and
        $null -eq $savedProfile.PSObject.Properties['veterinarianLicenseNumber']) 'Clinic profiles must not expose obsolete clinician fields.'
    $profile.timeZoneId = 'Invalid/Zone'
    $null = Request $owner 'clinic' 'PUT' $profile 400 $clinic.id
    $profile.timeZoneId = 'America/Mexico_City'
    $credentials = @{ professionalTitles = 'DVM'; licenseNumber = 'TEST-123'; professionalName = 'Alex Sample'; professionalPhone = '5550101' }
    $null = Request $staff 'clinicians/vet/credentials' 'PUT' $credentials 403
    $null = Request $vet 'clinicians/another-vet/credentials' 'PUT' $credentials 403
    $null = Request $vet 'clinicians/vet/credentials' 'PUT' $credentials 204
    $null = Request $admin 'clinicians/vet/credentials' 'PUT' $credentials 204
    $patient = Request $staff 'patients' 'POST' @{
        name = 'Luna'; species = 'Feline'
        newGuardian = @{ name = 'Guardian'; phone = '5550100' }
    } 201
    Check ($patient.guardianName -eq 'Guardian') 'Combined intake should create and link the guardian.'
    $agePatient = Request $staff 'patients' 'POST' @{
        name = 'Estimated age'; species = 'Canine'; newGuardian = @{ name = 'Age guardian'; phone = '5550199' }; estimatedAgeMonths = 15
    } 201
    Check ($agePatient.estimatedAgeMonths -eq 15 -and $agePatient.estimatedAgeRecordedOn) 'Estimated ages must retain their reference date.'
    $allPatients = @(Request $staff 'patients')
    $firstPatient = @(Request $staff 'patients?skip=0&take=1')
    $secondPatient = @(Request $staff 'patients?skip=1&take=1')
    $afterLast = @(Request $staff 'patients?skip=2&take=1')
    Check ($allPatients.Count -eq 2 -and $firstPatient.Count -eq 1 -and $secondPatient.Count -eq 1 -and
        $firstPatient[0].id -eq $allPatients[0].id -and $secondPatient[0].id -eq $allPatients[1].id -and
        $afterLast.Count -eq 0) 'Patient pages must preserve the complete ordered list without duplicates.'
    $null = Request $staff 'patients?skip=-1&take=1' 'GET' $null 400
    $null = Request $staff 'patients?take=201' 'GET' $null 400
    $ageUpdate = @{
        name = 'Estimated age'; species = 'Canine'; breed = ''; sex = 'Unknown'; color = ''
        distinguishingFeatures = ''; dateOfBirth = $null; isActive = $true
    }
    $unchangedAge = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate
    Check ($unchangedAge.estimatedAgeMonths -eq 15 -and $unchangedAge.estimatedAgeRecordedOn -eq $agePatient.estimatedAgeRecordedOn) 'Unrelated updates must not reset an estimated age reference.'
    $ageUpdate.updateEstimatedAge = $true; $ageUpdate.estimatedAgeMonths = 0
    $zeroAge = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate
    Check ($zeroAge.estimatedAgeMonths -eq 0 -and $zeroAge.estimatedAgeRecordedOn) 'A zero-month estimate must not become unknown.'
    $ageUpdate.estimatedAgeMonths = -1
    $null = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate 400
    $ageUpdate.estimatedAgeMonths = 2401
    $null = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate 400
    $ageUpdate.estimatedAgeMonths = 12; $ageUpdate.dateOfBirth = '2025-01-01'
    $null = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate 400
    $ageUpdate.estimatedAgeMonths = $null
    $knownAge = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate
    Check ($knownAge.dateOfBirth -eq '2025-01-01' -and $null -eq $knownAge.estimatedAgeMonths -and $null -eq $knownAge.estimatedAgeRecordedOn) 'A known birth date replaces the estimate.'
    $ageUpdate.dateOfBirth = $null; $ageUpdate.estimatedAgeMonths = $null
    $unknownAge = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate
    Check ($null -eq $unknownAge.dateOfBirth -and $null -eq $unknownAge.estimatedAgeMonths -and $null -eq $unknownAge.estimatedAgeRecordedOn) 'An explicitly cleared estimate must remain unknown.'
    $legacyContact = Request $staff "guardians/$($patient.guardianId)"
    Check ($legacyContact.phoneCountry -eq 'CA' -and $legacyContact.addressCountry -eq 'CA' -and !$legacyContact.phoneCountryConfirmed) 'Omitted country fields use the clinic default without assuming that a legacy client supplied a national number.'
    $updatedContact = Request $staff "guardians/$($patient.guardianId)" 'PUT' @{
        name = 'Guardian'; phone = '5550100'; alternatePhone = ''; address = 'Main street'
        identityType = ''; identityNumber = ''; identityDocumentUrl = ''; phoneCountry = 'MX'
        addressCountry = 'MX'; addressState = 'Sonora'; addressNeighborhood = 'Centro'; addressPostalCode = '83000'
    }
    Check ($updatedContact.phoneCountryConfirmed -and $updatedContact.phoneCountry -eq 'MX' -and $updatedContact.addressState -eq 'Sonora' -and
        $updatedContact.addressNeighborhood -eq 'Centro' -and $updatedContact.addressPostalCode -eq '83000') 'Guardian phone country and structured address must persist on update.'
    $roundTrip = Request $staff "patients/$($patient.id)"
    Check ($roundTrip.guardians[0].addressCountry -eq 'MX' -and $roundTrip.guardians[0].addressNeighborhood -eq 'Centro') 'Patient details must return structured guardian addresses.'
    $profile.defaultCountry = 'MX'
    $null = Request $admin 'clinic' 'PUT' $profile
    $clinicians = Request $admin 'clinicians'
    Check (@($clinicians).Count -eq 1 -and $clinicians.objectId -eq 'vet') 'Only veterinarians should be available for scheduling.'
    $null = Request $admin "patients/$($patient.id)/consultations" 'POST' @{ clinicianObjectId = 'vet' } 403
    $null = Request $admin "patients/$($patient.id)/weights" 'POST' @{ value = 3; unit = 'kg'; measuredOn = '2026-10-07'; recordedBy = 'admin' } 403
    $path = "patients/$($patient.id)/files"
    $photo = Join-Path $directory 'photo.png'
    $bytes = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=')
    [IO.File]::WriteAllBytes($photo, $bytes)
    $form = @{ file = Get-Item $photo }
    $denied = Invoke-WebRequest "$staff/api/$path" -Method Post -Form $form -SkipHttpErrorCheck
    Check ($denied.StatusCode -eq 403) 'Reception cannot attach files.'
    $upload = Invoke-WebRequest "$vet/api/$path" -Method Post -Form $form
    $file = ConvertFrom-Json $upload.Content
    Check ($upload.StatusCode -eq 201 -and $file.size -eq $bytes.Length) 'Upload must return file metadata.'
    $stored = Get-ChildItem (Join-Path $directory 'attachments') -Recurse -File
    Check ($stored.Name -eq ([guid]$file.id).ToString('N') -and $stored.Length -eq $bytes.Length) 'Local files must use opaque IDs outside the database.'
    $files = Request $staff $path
    Check ($files.id -eq $file.id -and !$files.content) 'Reception should see metadata without file bytes.'
    $download = Invoke-WebRequest "$staff/api/$path/$($file.id)"
    $tag = $download.Headers['ETag'] | Select-Object -First 1
    Check ($tag -and ($download.Headers['Cache-Control'] -join ',') -match 'private' -and
        ($download.Headers['Cache-Control'] -join ',') -match 'no-cache' -and
        ($download.Headers['Vary'] -join ',') -match 'Authorization' -and
        ($download.Headers['Vary'] -join ',') -match 'X-EasyVet-Clinic-Id') 'Photos require private, access-scoped revalidation.'
    $cached = Invoke-WebRequest "$staff/api/$path/$($file.id)" -Headers @{ 'If-None-Match' = $tag } -SkipHttpErrorCheck
    Check ($cached.StatusCode -eq 304 -and !$cached.Content -and
        ($cached.Headers['Cache-Control'] -join ',') -match 'no-cache') 'Unchanged photos must revalidate without transferring bytes.'
    $weakCached = Invoke-WebRequest "$staff/api/$path/$($file.id)" -Headers @{ 'If-None-Match' = "W/$tag" } -SkipHttpErrorCheck
    Check ($weakCached.StatusCode -eq 304) 'Weak validators must revalidate photos.'
    $staffId = ((Request $admin 'clinic/users') | Where-Object displayName -eq 'staff').id
    $null = Request $admin "clinic/users/$staffId" 'PUT' @{ role = 'Staff'; isActive = $false } 204
    $suspendedPhoto = Invoke-WebRequest "$staff/api/$path/$($file.id)" -Headers @{ 'If-None-Match' = $tag } -SkipHttpErrorCheck
    Check ($suspendedPhoto.StatusCode -eq 403) 'Cached photos must not bypass revoked access.'
    $null = Request $admin "clinic/users/$staffId" 'PUT' @{ role = 'Staff'; isActive = $true } 204
    $null = Request $staff "$path/$($file.id)/portrait" 'PUT' $null 403
    $null = Request $vet "$path/$($file.id)/portrait" 'PUT' $null 204
    $updated = Request $staff "patients/$($patient.id)"
    Check ($updated.photoUrl -eq "/api/$path/$($file.id)") 'The portrait should reference the private image.'
    Check ([Convert]::ToBase64String($download.Content) -eq [Convert]::ToBase64String($bytes)) 'File bytes must round trip.'
    $other = Request $owner 'onboarding/clinic' 'POST' @{ name = 'Other clinic'; address = ''; logoUrl = '' } 201
    Check ((Request $owner 'clinic' 'GET' $null 200 $other.id).theme -eq 'forest') 'Themes must not leak across clinics.'
    $null = Request $owner "$path/$($file.id)" 'GET' $null 404 $other.id
    $foreignCached = Invoke-WebRequest "$owner/api/$path/$($file.id)" -Headers @{
        'X-EasyVet-Clinic-Id' = $other.id; 'If-None-Match' = $tag
    } -SkipHttpErrorCheck
    Check ($foreignCached.StatusCode -eq 404) 'A photo validator must not bypass clinic isolation.'
    $foreignUpload = Invoke-WebRequest "$owner/api/$path" -Headers @{ 'X-EasyVet-Clinic-Id' = $other.id } -Method Post -Form $form -SkipHttpErrorCheck
    Check ($foreignUpload.StatusCode -eq 404) 'Attachment uploads cannot cross clinic boundaries.'
    $branding = $profile.Clone()
    $branding.timeZoneId = 'America/Hermosillo'
    $branding.logoContent = [Convert]::ToBase64String($bytes)
    $null = Request $staff 'clinic' 'PUT' $branding 403
    $null = Request $vet 'clinic' 'PUT' $branding 403
    $branded = Request $admin 'clinic' 'PUT' $branding
    Check ($branded.timeZoneId -eq 'America/Hermosillo' -and $branded.logoUrl.StartsWith('/api/clinic/logo/')) 'Save a private logo and time zone.'
    $logo = Invoke-WebRequest "$staff$($branded.logoUrl)"
    Check ([Convert]::ToBase64String($logo.Content) -eq $branding.logoContent) 'Members can read their clinic logo.'
    $logoTag = $logo.Headers['ETag'] | Select-Object -First 1
    $cachedLogo = Invoke-WebRequest "$staff$($branded.logoUrl)" -Headers @{ 'If-None-Match' = $logoTag } -SkipHttpErrorCheck
    Check ($logoTag -and $cachedLogo.StatusCode -eq 304 -and !$cachedLogo.Content -and
        ($logo.Headers['Cache-Control'] -join ',') -match 'private' -and
        ($logo.Headers['Cache-Control'] -join ',') -match 'no-cache') 'Unchanged private logos must revalidate without transferring bytes.'
    $null = Request $owner $branded.logoUrl.Substring(5) 'GET' $null 404 $other.id
    $replacement = Request $admin 'clinic' 'PUT' $branding
    $null = Request $staff $branded.logoUrl.Substring(5) 'GET' $null 404
    $oldLogo = Invoke-WebRequest "$staff$($branded.logoUrl)" -Headers @{ 'If-None-Match' = $logoTag } -SkipHttpErrorCheck
    Check ($oldLogo.StatusCode -eq 404) 'A cached logo must not survive replacement.'
    $branding.logoContent = 'bm90IGFuIGltYWdl'
    $null = Request $admin 'clinic' 'PUT' $branding 400
    Check ((Request $staff 'clinic').logoUrl -eq $replacement.logoUrl) 'Invalid uploads must preserve the previous logo.'
    $null = Request $admin 'clinic' 'PUT' $profile
    $null = Request $staff $replacement.logoUrl.Substring(5) 'GET' $null 404
    Check (@(Get-ChildItem (Join-Path $directory 'attachments') -Recurse -File).Count -eq 1) 'Removed logos must not remain in storage.'
    Remove-Item -LiteralPath $stored.FullName
    $null = Request $staff "$path/$($file.id)" 'GET' $null 503
    [IO.File]::WriteAllBytes($stored.FullName, $bytes)
    Check ($file.fileName -match '^Photo \d{4}-\d{2}-\d{2} .* UTC\.png$') 'Unnamed photos must include the upload date.'
    $null = Request $staff "$path/$($file.id)/name" 'PUT' @{ name = 'Paw' } 403
    $renamed = Request $vet "$path/$($file.id)/name" 'PUT' @{ name = 'Paw' }
    Check ($renamed.fileName -eq 'Paw.png') 'Renaming must preserve the image extension.'
    $renamedDownload = Invoke-WebRequest "$staff/api/$path/$($file.id)" -Headers @{ 'If-None-Match' = $tag } -SkipHttpErrorCheck
    $renamedTag = $renamedDownload.Headers['ETag'] | Select-Object -First 1
    Check ($renamedDownload.StatusCode -eq 200 -and $renamedTag -ne $tag -and
        ($renamedDownload.Headers['Content-Disposition'] -join ',') -match 'Paw.png') 'Renaming must invalidate cached download metadata.'
    $null = Request $staff "$path/$($file.id)" 'DELETE' $null 403
    $null = Request $vet "$path/$($file.id)" 'DELETE' $null 204
    $null = Request $staff "$path/$($file.id)" 'GET' $null 404
    $deletedPhoto = Invoke-WebRequest "$staff/api/$path/$($file.id)" -Headers @{ 'If-None-Match' = $renamedTag } -SkipHttpErrorCheck
    Check ($deletedPhoto.StatusCode -eq 404) 'A cached photo must not survive deletion.'
    Check (!(Test-Path $stored.FullName) -and !(Request $staff "patients/$($patient.id)").photoUrl) 'Delete must clear storage and portrait.'
    $adminUpload = Invoke-WebRequest "$admin/api/$path" -Method Post -Form $form
    $adminFile = ConvertFrom-Json $adminUpload.Content
    Check ($adminUpload.StatusCode -eq 201 -and $adminFile.size -eq $bytes.Length) 'Clinic administrators can upload patient attachments.'
    $edited = Request $admin "$path/$($adminFile.id)/name" 'PUT' @{ name = 'Exam'; description = 'Left paw' }
    Check ($edited.fileName -eq 'Exam.png' -and $edited.description -eq 'Left paw') 'Administrators can edit photo details.'
    $renamedAgain = Request $vet "$path/$($adminFile.id)/name" 'PUT' @{ name = 'Follow up' }
    Check ($renamedAgain.description -eq 'Left paw') 'Older clients must not erase the description when renaming.'
    $null = Request $vet "$path/$($adminFile.id)/name" 'PUT' @{ name = 'Exam'; description = ('x' * 1001) } 400
    $null = Request $owner "$path/$($adminFile.id)" 'DELETE' $null 404 $other.id
    $null = Request $admin "$path/$($adminFile.id)" 'DELETE' $null 204
    $portrait = Invoke-WebRequest "$staff/api/patients/$($patient.id)/portrait" -Method Post -Form $form
    $portraitFile = ConvertFrom-Json $portrait.Content
    Check ($portrait.StatusCode -eq 201 -and (Request $staff "patients/$($patient.id)").photoUrl -eq "/api/$path/$($portraitFile.id)") 'Reception can upload a profile photo during intake.'
    $portraitDownload = Invoke-WebRequest "$staff/api/$path/$($portraitFile.id)"
    Check ([Convert]::ToBase64String($portraitDownload.Content) -eq [Convert]::ToBase64String($bytes)) 'Intake portrait bytes must round trip.'
    $foreign = Invoke-WebRequest "$owner/api/patients/$($patient.id)/portrait" -Headers @{ 'X-EasyVet-Clinic-Id' = $other.id } -Method Post -Form $form -SkipHttpErrorCheck
    Check ($foreign.StatusCode -eq 404) 'Profile photos cannot cross clinic boundaries.'
    $pdf = Join-Path $directory 'document.pdf'
    [IO.File]::WriteAllText($pdf, '%PDF-test')
    $pdfUpload = Invoke-WebRequest "$admin/api/$path" -Method Post -Form @{ file = Get-Item $pdf }
    $pdfFile = ConvertFrom-Json $pdfUpload.Content
    $pdfDownload = Invoke-WebRequest "$staff/api/$path/$($pdfFile.id)"
    Check (($pdfDownload.Headers['Cache-Control'] -join ',') -match 'no-store' -and !$pdfDownload.Headers['ETag']) 'PDF attachments must remain uncached.'
    $pdfUrl = "$path/$($pdfFile.id)"
    $null = Request $staff "$pdfUrl/name" 'PUT' @{ name = 'Not allowed'; description = 'Reception edit' } 403
    $null = Request $owner "$pdfUrl/name" 'PUT' @{ name = 'Other clinic' } 404 $other.id
    $editedPdf = Request $admin "$pdfUrl/name" 'PUT' @{ name = '  Lab results  '; description = '  Preoperative blood work  ' }
    Check ($editedPdf.id -eq $pdfFile.id -and $editedPdf.fileName -eq 'Lab results.pdf' -and
        $editedPdf.description -eq 'Preoperative blood work' -and $editedPdf.size -eq $pdfFile.size -and
        $editedPdf.contentType -eq 'application/pdf' -and $editedPdf.uploadedAt -eq $pdfFile.uploadedAt) 'PDF metadata edits must trim text and preserve the extension, attachment identity and upload metadata.'
    $reloadedPdf = @(Request $staff $path) | Where-Object id -eq $pdfFile.id
    Check ($reloadedPdf.fileName -eq $editedPdf.fileName -and $reloadedPdf.description -eq $editedPdf.description) 'PDF names and descriptions must persist for other clinic members.'
    $renamedPdfDownload = Invoke-WebRequest "$staff/api/$pdfUrl"
    Check (($renamedPdfDownload.Headers['Content-Disposition'] -join ',') -match 'Lab results.pdf' -and
        [Convert]::ToBase64String($renamedPdfDownload.Content) -eq [Convert]::ToBase64String($pdfDownload.Content)) 'Existing PDF links must download unchanged bytes with the new file name.'
    $null = Request $vet "$pdfUrl/name" 'PUT' @{ name = '../escape' } 400
    $null = Request $vet "$pdfUrl/name" 'PUT' @{ name = ('x' * 196) } 400
    $null = Request $vet "$pdfUrl/name" 'PUT' @{ name = 'Invalid edit'; description = ('x' * 1001) } 400
    $afterInvalidEdit = @(Request $staff $path) | Where-Object id -eq $pdfFile.id
    Check ($afterInvalidEdit.fileName -eq $editedPdf.fileName -and $afterInvalidEdit.description -eq $editedPdf.description) 'Rejected PDF edits must not change saved metadata.'
    $renamedPdf = Request $vet "$pdfUrl/name" 'PUT' @{ name = 'Follow.up' }
    Check ($renamedPdf.fileName -eq 'Follow.up.pdf' -and $renamedPdf.description -eq $editedPdf.description) 'Veterinarians can rename PDFs without erasing omitted descriptions.'
    $clearedPdf = Request $vet "$pdfUrl/name" 'PUT' @{ description = '' }
    Check ($clearedPdf.fileName -eq $renamedPdf.fileName -and $clearedPdf.description -eq '') 'Clearing a PDF description without a name must preserve its file name.'
    $blankPdf = Request $admin "$pdfUrl/name" 'PUT' @{ name = '  '; description = 'Reviewed' }
    Check ($blankPdf.fileName -eq $renamedPdf.fileName -and $blankPdf.description -eq 'Reviewed') 'A blank PDF name must preserve the current name while updating its description.'
    $null = Request $vet "$pdfUrl/portrait" 'PUT' $null 404
    $null = Request $staff "$path/$($pdfFile.id)" 'DELETE' $null 403
    $null = Request $vet "$path/$($pdfFile.id)" 'DELETE' $null 204
    $pdfUpload = Invoke-WebRequest "$vet/api/$path" -Method Post -Form @{ file = Get-Item $pdf }
    $pdfFile = ConvertFrom-Json $pdfUpload.Content
    $null = Request $admin "$path/$($pdfFile.id)" 'DELETE' $null 204
    $invalidPortrait = Invoke-WebRequest "$staff/api/patients/$($patient.id)/portrait" -Method Post -Form @{ file = Get-Item $pdf } -SkipHttpErrorCheck
    Check ($invalidPortrait.StatusCode -eq 400) 'Profile photo upload must not allow documents.'
    $largePortrait = Join-Path $directory 'large-portrait.png'
    $largeBytes = [byte[]]::new(250 * 1024 + 1)
    [Array]::Copy($bytes, $largeBytes, $bytes.Length)
    [IO.File]::WriteAllBytes($largePortrait, $largeBytes)
    $tooLarge = Invoke-WebRequest "$staff/api/patients/$($patient.id)/portrait" -Method Post -Form @{ file = Get-Item $largePortrait } -SkipHttpErrorCheck
    Check ($tooLarge.StatusCode -eq 400) 'Profile photos larger than 250 KiB must be rejected.'
    [IO.File]::WriteAllText($photo, 'Not a PNG')
    $invalid = Invoke-WebRequest "$vet/api/$path" -Method Post -Form $form -SkipHttpErrorCheck
    Check ($invalid.StatusCode -eq 400) 'Reject mismatched image signatures.'
    $invalidPortrait = Invoke-WebRequest "$staff/api/patients/$($patient.id)/portrait" -Method Post -Form $form -SkipHttpErrorCheck
    Check ($invalidPortrait.StatusCode -eq 400) 'Reject profile photos with mismatched image signatures.'
    $null = Request $staff 'patients' 'POST' @{
        guardianIds = @(); name = 'Duplicate'; species = 'Feline'; breed = ''; sex = ''; weight = ''; color = ''; allergies = ''
        newGuardian = @{ name = 'Duplicate'; phone = '5550100' }
    } 409
    $second = Request $staff 'guardians' 'POST' @{ name = 'Second guardian'; phone = '5550200' } 201
    $null = Request $staff "patients/$($patient.id)/guardians/$($second.id)" 'POST' $null 204
    $null = Request $staff "patients/$($patient.id)/primary-guardian/$($second.id)" 'PUT' $null 204
    $searched = Request $staff 'patients?query=5550100'
    Check (@($searched).Count -eq 1) 'Patient search must include secondary guardians.'
    $pagedSearch = @(Request $staff 'patients?query=5550100&skip=0&take=51')
    Check ($pagedSearch.Count -eq 1 -and $pagedSearch[0].id -eq $patient.id) 'Paged searches must include secondary guardians.'
    $null = Request $vet "patients/$($patient.id)/weights" 'POST' @{ value = 4.25; unit = 'kg'; measuredOn = '2026-10-07'; recordedBy = 'vet' } 201
    $null = Request $vet "patients/$($patient.id)/weights" 'POST' @{ value = 3; unit = 'kg'; measuredOn = '2025-01-01'; recordedBy = 'vet' } 201
    $record = Request $staff "patients/$($patient.id)"
    Check ($record.weight -eq '4.25 kg') 'Backdated measurement must not replace the current weight.'
    $null = Request $staff "patients/$($patient.id)/weights" 'POST' @{ value = 4; unit = 'kg'; measuredOn = '2026-10-07'; recordedBy = 'staff' } 403
    $null = Request $vet "patients/$($agePatient.id)/weights" 'POST' @{ value = 0.125; unit = 'kg'; measuredOn = '2026-10-07'; recordedBy = 'vet' } 201
    Check ((Request $staff "patients/$($agePatient.id)").weight -eq '0.125 kg') 'A weight recorded in grams must not lose precision in the patient summary.'
    $null = Request $vet "patients/$($agePatient.id)/weights" 'POST' @{ value = 0.1256; unit = 'kg'; measuredOn = '2026-10-07'; recordedBy = 'vet' } 400
    $appointmentRequest = @{ patientId = $patient.id; startsAt = '2026-10-08T09:00:00Z'; localStartsAt = '2026-10-08T09:00'; reason = 'General consultation'; clinicianName = ''; clinicianObjectId = 'vet'; durationMinutes = 45 }
    $appointment = Request $staff 'appointments' 'POST' $appointmentRequest 201
    $inactiveSlot = $appointmentRequest.Clone()
    $inactiveSlot.patientId = $agePatient.id
    $inactiveSlot.localStartsAt = '2026-10-14T12:00'
    $beforeDeactivation = Request $staff 'appointments' 'POST' $inactiveSlot 201
    $ageUpdate.isActive = $false
    $null = Request $staff "patients/$($agePatient.id)" 'PUT' $ageUpdate
    $null = Request $vet "patients/$($agePatient.id)/consultations" 'POST' @{ clinicianObjectId = 'vet' } 409
    $inactiveSlot.expectedVersion = $beforeDeactivation.version
    $inactiveSlot.status = 'Cancelled'
    $inactiveCancelled = Request $staff "appointments/$($beforeDeactivation.id)" 'PUT' $inactiveSlot
    Check ($inactiveCancelled.status -eq 'Cancelled' -and !$inactiveCancelled.patientActive) 'Existing appointments of inactive patients can still be cancelled.'
    $inactiveSlot.expectedVersion = $inactiveCancelled.version
    $inactiveSlot.status = 'Scheduled'
    $null = Request $staff "appointments/$($beforeDeactivation.id)" 'PUT' $inactiveSlot 404
    Check (([DateTimeOffset]$appointment.startsAt).UtcDateTime.Hour -eq 15) 'Clinic time zone must determine the scheduled instant.'
    $appointmentRequest.localStartsAt = '2026-10-08T09:30'
    $null = Request $staff 'appointments' 'POST' $appointmentRequest 409
    $appointmentRequest.clinicianObjectId = 'owner'
    $null = Request $owner 'appointments' 'POST' $appointmentRequest 201 $clinic.id
    $appointmentRequest.clinicianObjectId = 'vet'
    $appointmentRequest.status = 'CheckedIn'
    $appointmentRequest.expectedVersion = $appointment.version
    $appointmentRequest.localStartsAt = '2026-10-08T09:00'
    $appointment = Request $staff "appointments/$($appointment.id)" 'PUT' $appointmentRequest
    $null = Request $staff "appointments/$($appointment.id)" 'PUT' $appointmentRequest 409
    $null = Request $owner "patients/$($patient.id)/consultations" 'POST' @{ appointmentId = $appointment.id; clinicianObjectId = 'owner' } 400 $clinic.id
    $visit = Request $vet "patients/$($patient.id)/consultations" 'POST' @{ appointmentId = $appointment.id; clinicianObjectId = 'vet' } 201
    $retry = Request $vet "patients/$($patient.id)/consultations" 'POST' @{ appointmentId = $appointment.id; clinicianObjectId = 'vet' }
    Check ($visit.id -eq $retry.id) 'Starting care twice from an appointment must return the same consultation.'
    $appointmentRequest.localStartsAt = '2026-10-09T09:00'
    $parallelAppointment = Request $staff 'appointments' 'POST' $appointmentRequest 201
    $client = [Net.Http.HttpClient]::new()
    $contents = [Collections.Generic.List[Net.Http.StringContent]]::new()
    try {
        $payload = ConvertTo-Json @{ appointmentId = $parallelAppointment.id }
        $tasks = 1..3 | ForEach-Object {
            $content = [Net.Http.StringContent]::new($payload, [Text.Encoding]::UTF8, 'application/json')
            $contents.Add($content)
            $client.PostAsync("$vet/api/patients/$($patient.id)/consultations", $content)
        }
        $startedIds = foreach ($task in $tasks) {
            $response = $task.GetAwaiter().GetResult()
            try {
                $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                Check ([int]$response.StatusCode -in @(200, 201)) "Concurrent consultation start failed: $body"
                (ConvertFrom-Json $body).id
            } finally { $response.Dispose() }
        }
        Check (@($startedIds | Select-Object -Unique).Count -eq 1) 'Concurrent appointment starts must create only one consultation.'
    } finally {
        foreach ($content in $contents) { $content.Dispose() }
        $client.Dispose()
    }
    $visit = Request $vet "consultations/$($visit.id)"
    Check ($null -eq $visit.prescriptionLastUpdatedAt) 'A consultation without a clinical save must not report a last-saved time.'
    Check ($visit.clinicianName -eq 'Alex Sample' -and $visit.clinicianTitles -eq 'DVM' -and $visit.clinicianLicenseNumber -eq 'TEST-123' -and $visit.clinicianPhone -eq '5550101') 'Clinical attribution must snapshot the assigned clinician.'
    $consultationMatches = @(Request $staff 'consultations?query=Luna&status=InProgress')
    $listedVisit = $consultationMatches | Where-Object { $_.id -eq $visit.id }
    Check ($null -ne $listedVisit -and $listedVisit.patientName -eq 'Luna' -and
        $listedVisit.guardianName -eq $record.guardianName -and $listedVisit.clinicianName -eq $visit.clinicianName -and
        $listedVisit.startedAt -eq $visit.startedAt -and $listedVisit.status -eq $visit.status) 'Consultation search must preserve its list fields and active status.'
    Check (@(Request $staff 'consultations?query=Luna&status=Cancelled').Count -eq 0) 'Consultation status filters must not include active visits.'
    $null = Request $vet 'clinicians/vet/credentials' 'PUT' @{ professionalTitles = 'DVM'; licenseNumber = 'TEST-456'; professionalName = 'Updated Name'; professionalPhone = '5550102' } 204
    $original = Request $vet "consultations/$($visit.id)"
    Check ($original.clinicianName -eq 'Alex Sample' -and $original.clinicianPhone -eq '5550101' -and $original.clinicianLicenseNumber -eq 'TEST-123') 'Reprints must preserve the original professional contact details.'
    $save = @{ chiefComplaint = 'Routine'; clinicalNotes = 'Healthy'; diagnosis = 'Wellness'; instructions = 'Follow up'; status = 'InProgress'
        prescriptionItems = @(
            @{ medicationName = 'External medication'; presentation = 'Tablet'; concentration = '3 mg/ml'; dosageDirections = 'As directed'; sortOrder = 0 }
            @{ medicationName = 'Other medication'; presentation = 'Capsule'; concentration = '9 mg'; dosageDirections = 'As directed'; sortOrder = 1 }
        ); expectedVersion = $visit.version }
    $null = Request $staff "consultations/$($visit.id)" 'PUT' $save 403
    $null = Request $admin "consultations/$($visit.id)" 'PUT' $save 403
    $published = Request $vet "consultations/$($visit.id)" 'PUT' $save
    Check ($null -ne $published.prescriptionLastUpdatedAt -and $published.prescriptionItems.Count -eq 2) 'The first clinical save must publish complete medication and record its timestamp.'
    $save.expectedVersion = $published.version
    $save.prescriptionItems[0].id = $published.prescriptionItems[0].id
    $save.prescriptionItems[1].id = $published.prescriptionItems[1].id
    $visit = $published
    $draftInput = @{ content = @{ chiefComplaint = 'Draft'; clinicalNotes = 'Exam findings'; diagnosis = 'Working assessment'; instructions = 'Review tomorrow'
        prescriptionItems = @(@{ medicationName = ''; presentation = ''; concentration = ''; dosageDirections = ''; sortOrder = 0 }) }
        baseVersion = $visit.version; expectedDraftVersion = 0 }
    $draft = Request $vet "consultations/$($visit.id)/draft" 'PUT' $draftInput
    Check ($draft.version -eq 1 -and $draft.content.prescriptionItems[0].medicationName -eq '') 'Incomplete medications must persist in a separate draft.'
    $null = Request $staff "consultations/$($visit.id)/draft" 'GET' $null 403
    $null = Request $admin "consultations/$($visit.id)/draft" 'GET' $null 403
    $null = Request $owner "consultations/$($visit.id)/draft" 'GET' $null 404 $other.id
    $null = Request $vet "consultations/$($visit.id)/draft" 'PUT' $draftInput 409
    $reloadedDraft = Request $vet "consultations/$($visit.id)/draft"
    Check ($reloadedDraft.content.chiefComplaint -eq 'Draft' -and $reloadedDraft.version -eq 1) 'A saved draft must be recoverable.'
    $progressSave = @{ chiefComplaint = 'Draft'; clinicalNotes = 'Exam findings'; diagnosis = 'Working assessment'
        instructions = 'Review tomorrow'; status = 'InProgress'; prescriptionItems = @()
        expectedVersion = $visit.version; expectedDraftVersion = $draft.version; preserveIncompletePrescriptionDraft = $true }
    $mismatchedProgress = $progressSave.Clone()
    $mismatchedProgress.clinicalNotes = 'Not present in the saved draft'
    $null = Request $vet "consultations/$($visit.id)" 'PUT' $mismatchedProgress 409
    $progressed = Request $vet "consultations/$($visit.id)" 'PUT' $progressSave
    Check ($progressed.status -eq 'InProgress' -and $progressed.chiefComplaint -eq 'Draft' -and
        $progressed.clinicalNotes -eq 'Exam findings' -and $progressed.diagnosis -eq 'Working assessment' -and
        $progressed.instructions -eq 'Review tomorrow') 'Saving progress must publish clinical narrative fields while a prescription is incomplete.'
    Check ($progressed.prescriptionItems.Count -eq 2 -and
        $progressed.prescriptionItems[0].id -eq $published.prescriptionItems[0].id -and
        $progressed.prescriptionItems[0].medicationName -eq $published.prescriptionItems[0].medicationName -and
        $progressed.prescriptionItems[1].id -eq $published.prescriptionItems[1].id -and
        $progressed.prescriptionItems[1].dosageDirections -eq $published.prescriptionItems[1].dosageDirections -and
        $progressed.prescriptionLastUpdatedAt -eq $published.prescriptionLastUpdatedAt) 'Saving progress must leave the official prescription and its timestamp unchanged.'
    $preservedDraft = Request $vet "consultations/$($visit.id)/draft"
    Check ($preservedDraft.version -eq $draft.version + 1 -and $preservedDraft.baseVersion -eq $progressed.version -and
        $preservedDraft.content.prescriptionItems[0].medicationName -eq '') 'Saving progress must retain and rebase the incomplete private prescription atomically.'
    Check ($progressed.draft.version -eq $preservedDraft.version -and $progressed.draft.baseVersion -eq $progressed.version) 'The update response must return the rebased draft needed for client recovery.'
    $staleProgress = $progressSave.Clone()
    $staleProgress.expectedVersion = $progressed.version
    $null = Request $vet "consultations/$($visit.id)" 'PUT' $staleProgress 409
    $invalidCompletion = $progressSave.Clone()
    $invalidCompletion.status = 'Completed'
    $invalidCompletion.expectedVersion = $progressed.version
    $invalidCompletion.expectedDraftVersion = $preservedDraft.version
    $null = Request $vet "consultations/$($visit.id)" 'PUT' $invalidCompletion 400
    $afterInvalidCompletion = Request $vet "consultations/$($visit.id)"
    Check ($afterInvalidCompletion.status -eq 'InProgress' -and $afterInvalidCompletion.version -eq $progressed.version) 'A rejected incomplete completion must not change the clinical record.'
    $visit = $progressed
    $draft = $preservedDraft
    $draftInput.baseVersion = $progressed.version
    $draftInput.content = $save; $draftInput.expectedDraftVersion = $draft.version
    $draft = Request $vet "consultations/$($visit.id)/draft" 'PUT' $draftInput
    $save.expectedDraftVersion = $draft.version
    $save.expectedVersion = $progressed.version
    $saved = Request $vet "consultations/$($visit.id)" 'PUT' $save
    $null = Request $vet "consultations/$($visit.id)/draft" 'GET' $null 204
    $save.Remove('expectedDraftVersion')
    Check ($null -ne $saved.prescriptionLastUpdatedAt) 'Publishing the completed prescription must record its timestamp.'
    $null = Request $vet "consultations/$($visit.id)" 'PUT' $save 409
    $save.expectedVersion = $saved.version
    $save.prescriptionItems[0].id = $saved.prescriptionItems[0].id
    $save.prescriptionItems[1].id = $saved.prescriptionItems[1].id
    $save.status = 'Completed'
    $completed = Request $vet "consultations/$($visit.id)" 'PUT' $save
    Check ($completed.prescriptionItems[0].id -eq $saved.prescriptionItems[0].id) 'Prescription identifiers should remain stable.'
    $completedAppointment = @(Request $staff 'appointments?date=2026-10-08') | Where-Object { $_.id -eq $appointment.id }
    $save.expectedVersion = $completed.version
    $save.status = 'InProgress'
    $null = Request $vet "consultations/$($visit.id)" 'PUT' $save 409
    $save.status = 'Completed'
    $save.chiefComplaint = 'Updated complaint'; $save.clinicalNotes = 'Updated notes'
    $save.diagnosis = 'Updated diagnosis'; $save.instructions = 'Updated follow-up'
    $save.prescriptionItems[0].dosageDirections = 'Twice daily'
    $null = Request $staff "consultations/$($visit.id)" 'PUT' $save 403
    $null = Request $owner "consultations/$($visit.id)" 'PUT' $save 404 $other.id
    $corrected = Request $admin "consultations/$($visit.id)" 'PUT' $save
    Check ($corrected.status -eq 'Completed' -and $corrected.chiefComplaint -eq 'Updated complaint' -and
        $corrected.clinicalNotes -eq 'Updated notes' -and $corrected.diagnosis -eq 'Updated diagnosis' -and
        $corrected.instructions -eq 'Updated follow-up' -and $corrected.prescriptionItems[0].dosageDirections -eq 'Twice daily' -and
        $corrected.prescriptionItems[0].id -eq $saved.prescriptionItems[0].id) 'Completed care must retain its status and persist all corrected fields.'
    $null = Request $vet "consultations/$($visit.id)" 'PUT' $save 409
    $save.expectedVersion = $corrected.version
    $save.diagnosis = 'Veterinarian correction'
    $corrected = Request $vet "consultations/$($visit.id)" 'PUT' $save
    $save.expectedVersion = $corrected.version
    Start-Sleep -Milliseconds 20
    $resaved = Request $vet "consultations/$($visit.id)" 'PUT' $save
    Check ([DateTimeOffset]$resaved.prescriptionLastUpdatedAt -gt [DateTimeOffset]$corrected.prescriptionLastUpdatedAt) 'Every successful save must update the timestamp, even without content changes.'
    $corrected = $resaved
    $suggestions = Request $vet 'prescription-suggestions?query=eXtErNaL&medication=eXtErNaL%20medication'
    Check ($suggestions.medications -contains 'External medication' -and @($suggestions.concentrations).Count -eq 1 -and
        $suggestions.concentrations[0] -eq '3 mg/ml') 'Suggestions must be case insensitive and limit concentrations to the selected medication.'
    $null = Request $staff 'prescription-suggestions' 'GET' $null 403
    $otherSuggestions = Request $owner 'prescription-suggestions?query=External' 'GET' $null 200 $other.id
    Check ($otherSuggestions.medications.Count -eq 0) 'Prescription suggestions must not leak across clinics.'
    $persisted = Request $staff "consultations/$($visit.id)"
    Check ($persisted.diagnosis -eq 'Veterinarian correction' -and $persisted.instructions -eq 'Updated follow-up') 'Corrections must remain available after reloading.'
    Check ([DateTimeOffset]$persisted.prescriptionLastUpdatedAt -eq [DateTimeOffset]$corrected.prescriptionLastUpdatedAt) 'The last-saved timestamp must survive reloading.'
    $correctedAppointment = @(Request $staff 'appointments?date=2026-10-08') | Where-Object { $_.id -eq $appointment.id }
    Check ($correctedAppointment.status -eq 'Completed' -and $correctedAppointment.version -eq $completedAppointment.version) 'Corrections must not modify the completed appointment.'
    $null = Request $owner "consultations/$($visit.id)" 'DELETE' $null 409 $clinic.id
    $null = Request $vet "consultations/$($visit.id)/amendments" 'POST' @{ reason = 'Correction'; note = 'Updated follow-up recommendation'; expectedVersion = $corrected.version } 404
    $record = Request $staff "patients/$($patient.id)"
    Check (![string]::IsNullOrWhiteSpace($record.lastVisit)) 'Completed care must update last visit.'

    $templates = @(Request $staff 'clinic/document-templates')
    Check ($templates.Count -eq 9 -and @($templates | Where-Object { $_.clauses }).Count -eq 0) 'Clinics must start with separate template overrides; generic wording must not imply clinic approval.'
    $clause = @{ clauses = 'Clinic-approved anesthesia clauses.'; expectedVersion = 0 }
    $null = Request $vet 'clinic/document-templates/surgical-consent' 'PUT' $clause 403
    $null = Request $staff 'clinic/document-templates/surgical-consent' 'PUT' $clause 403
    $null = Request $admin 'clinic/document-templates/surgical-consent' 'PUT' $clause 204
    $null = Request $admin 'clinic/document-templates/surgical-consent' 'PUT' $clause 409
    $template = @(Request $vet 'clinic/document-templates') | Where-Object { $_.documentType -eq 'surgical-consent' }
    Check ($template.clauses -eq $clause.clauses -and $template.version -eq 1) 'All staff must load the same approved clauses.'
    foreach ($type in @('health-certificate', 'medical-report')) {
        $wording = @{ clauses = "Reviewed $type wording."; expectedVersion = 0 }
        $null = Request $staff "clinic/document-templates/$type" 'PUT' $wording 403
        $null = Request $admin "clinic/document-templates/$type" 'PUT' $wording 204
        $null = Request $admin "clinic/document-templates/$type" 'PUT' $wording 409
        $savedTemplate = @(Request $vet 'clinic/document-templates') | Where-Object { $_.documentType -eq $type }
        Check ($savedTemplate.clauses -eq $wording.clauses -and $savedTemplate.version -eq 1) 'Certificate and report wording must persist with the same access and version checks as consents.'
    }
    $otherTemplates = @(Request $owner 'clinic/document-templates' 'GET' $null 200 $other.id)
    Check (@($otherTemplates | Where-Object { $_.clauses }).Count -eq 0) 'Document clauses must never leak across clinics.'
    $clinicDetails = Request $staff 'clinic'
    $definitions = Get-Content (Join-Path $root 'WebClient\src\consentForms.json') -Raw | ConvertFrom-Json
    $policy = $definitions.'privacy-policy'
    $archive = "patients/$($patient.id)/consents"
    $privacy = @{
        id = [guid]::NewGuid()
        content = @{
            documentType = 'privacy-policy'; language = $clinicDetails.language; templateVersion = 0
            clauses = $policy.($clinicDetails.language) -join "`n"
            clinicName = $clinicDetails.name; clinicDescription = $clinicDetails.description
            clinicAddress = $clinicDetails.address; theme = $clinicDetails.theme; logo = $null
            guardianId = $record.guardianId; representative = 'Reception'
            fields = @{ Patient = $record.name; Guardian = $record.guardianName; Phone = $record.guardianPhone
                Date = '2026-10-08'; 'Privacy contact' = 'Office'; 'Retention period or criteria' = 'Clinic policy' }
            additionalInformation = 'Synthetic notes'; acknowledged = $true
            guardianSignature = @(, @(10, 12, 75, 55, 105, 30)); clinicSignature = $null
        }
    }
    $signed = Request $staff $archive 'POST' $privacy 201
    Check ($signed.summary.version -eq 1 -and $signed.summary.isSigned -and !$signed.approvedClauses -and
        $signed.fingerprint.Length -eq 64) 'A guardian may sign the privacy notice without clinic ink or an implied template approval.'
    $same = Request $staff $archive 'POST' $privacy
    Check ($same.summary.id -eq $signed.summary.id -and $same.fingerprint -eq $signed.fingerprint) 'A lost response must be safe to retry.'
    $privacy.content.additionalInformation = 'A later version'
    $null = Request $staff $archive 'POST' $privacy 409
    $privacy.id = [guid]::NewGuid()
    $privacy.content.guardianSignature = @(, @(10, 10, 10, 10))
    $null = Request $staff $archive 'POST' $privacy 400
    $privacy.content.guardianSignature = $null
    $privacy.content.acknowledged = $false
    $paper = Request $vet $archive 'POST' $privacy 201
    $history = @(Request $admin $archive)
    Check (!$paper.summary.isSigned -and $paper.summary.version -eq 2 -and $history.Count -eq 2 -and
        !$history[0].PSObject.Properties['content']) 'Paper copies must not count as signed or expose the body in the list.'
    $null = Request $owner $archive 'GET' $null 404 $other.id
    $null = Request $owner "$archive/$($signed.summary.id)" 'GET' $null 404 $other.id
    $null = Request $vet "patients/$($agePatient.id)/consents/$($signed.summary.id)" 'GET' $null 404
    $privacy.id = [guid]::NewGuid()
    $privacy.content.guardianId = 'not-linked'
    $null = Request $staff $archive 'POST' $privacy 404
    $privacy.content.guardianId = $record.guardianId
    $privacy.content.clauses = 'Not the reviewed wording'
    $null = Request $staff $archive 'POST' $privacy 409
    $null = Request $admin 'clinic/document-templates/privacy-policy' 'PUT' @{ expectedVersion = 0; clauses = 'New policy' } 204
    $privacy.content.clauses = $signed.content.clauses
    $null = Request $staff $archive 'POST' $privacy 409
    $firstVersion = Request $vet "$archive/$($signed.summary.id)"
    Check ($firstVersion.content.additionalInformation -eq 'Synthetic notes' -and $firstVersion.fingerprint -eq $signed.fingerprint -and
        $firstVersion.content.guardianSignature[0][2] -eq 75 -and $firstVersion.content.clauses -eq $signed.content.clauses) 'Another API process can verify the original wording and signature after template changes.'
    $null = Request $staff "$archive/$($signed.summary.id)" 'DELETE' $null 405
    $null = Request $staff "$archive/$($signed.summary.id)" 'PUT' $privacy 405
    $settings = Request $admin 'clinic/whatsapp'
    Check (!$settings.enabled -and $settings.simulated) 'WhatsApp must be disabled until explicitly configured, with simulation clearly marked.'
    $messagingSettings = @{ phoneNumberId = '10001'; templateLanguage = 'en_US'; prescriptionTemplate = 'clinic_prescription'
        confirmationTemplate = 'clinic_confirmation'; reminderTemplate = 'clinic_reminder'; enabled = $true
        appointmentConfirmations = $true; appointmentReminders = $true; expectedVersion = 0 }
    $null = Request $vet 'clinic/whatsapp' 'PUT' $messagingSettings 403
    $null = Request $staff 'clinic/whatsapp' 'PUT' $messagingSettings 403
    $settings = Request $admin 'clinic/whatsapp' 'PUT' $messagingSettings
    Check ($settings.enabled -and !$settings.PSObject.Properties['accessToken']) 'Clinic configuration must never return credentials.'
    $null = Request $admin 'clinic/whatsapp' 'PUT' $messagingSettings 409
    $permissionPath = "guardians/$($patient.guardianId)/whatsapp"
    $permission = Request $staff $permissionPath
    Check (!$permission.allowed) 'A contact phone number must not imply WhatsApp permission.'
    $null = Request $owner $permissionPath 'GET' $null 404 $other.id
    $permission = Request $staff $permissionPath 'PUT' @{
        phone = '+525555010000'; allowed = $true; evidence = 'Written test permission'; expectedVersion = 0
    }
    $secondGuardian = Request $staff 'guardians' 'POST' @{ name = 'Second guardian'; phone = '5550198' } 201
    $null = Request $staff "patients/$($patient.id)/guardians/$($secondGuardian.id)" 'POST' $null 204
    $null = Request $staff "guardians/$($secondGuardian.id)/whatsapp" 'PUT' @{
        phone = '+525555010001'; allowed = $true; evidence = 'Written test permission'; expectedVersion = 0
    }
    $excludedGuardian = Request $staff 'guardians' 'POST' @{ name = 'No permission'; phone = '5550197' } 201
    $null = Request $staff "patients/$($patient.id)/guardians/$($excludedGuardian.id)" 'POST' $null 204
    $recipients = @(Request $staff "patients/$($patient.id)/whatsapp-recipients")
    Check (@($recipients | Where-Object { $_.eligible }).Count -eq 2 -and @($recipients | Where-Object { !$_.eligible }).Count -eq 2) 'Recipients must include all authorized guardians and explicitly exclude contacts without permission.'
    $null = Request $staff "guardians/$($excludedGuardian.id)/whatsapp" 'PUT' @{
        phone = '+525555010000'; allowed = $true; evidence = 'Shared number with written permission'; expectedVersion = 0
    }
    $pdf = Join-Path $directory 'prescription.pdf'
    [IO.File]::WriteAllText($pdf, "%PDF-1.4`n%%EOF")
    $sendForm = @{ file = Get-Item $pdf; expectedVersion = $corrected.version }
    $forbidden = Invoke-WebRequest "$staff/api/consultations/$($visit.id)/whatsapp-prescription" -Method Post -Form $sendForm -SkipHttpErrorCheck
    Check ($forbidden.StatusCode -eq 403) 'Reception must not queue prescription PDFs.'
    $sent = Invoke-WebRequest "$vet/api/consultations/$($visit.id)/whatsapp-prescription" -Method Post -Form $sendForm -SkipHttpErrorCheck
    $sentBody = if ($sent.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($sent.Content) } else { $sent.Content }
    Check ($sent.StatusCode -eq 202) "A finalized prescription must be queued: $sentBody"
    $jobs = @(ConvertFrom-Json $sentBody)
    Check ($jobs.Count -eq 2) 'Three authorized guardians sharing two phone numbers must receive only two deliveries.'
    $again = Invoke-WebRequest "$vet/api/consultations/$($visit.id)/whatsapp-prescription" -Method Post -Form $sendForm
    Check (((@(ConvertFrom-Json $again.Content).id | Sort-Object) -join ',') -eq (($jobs.id | Sort-Object) -join ',')) 'Repeated sends must reuse the persisted delivery IDs.'
    $deadline = [DateTime]::UtcNow.AddSeconds(25)
    do {
        Start-Sleep -Milliseconds 500
        $history = @(Request $staff "clinic/whatsapp/deliveries?consultationId=$($visit.id)")
    } while (@($history | Where-Object { $_.status -ne 'Simulated' }).Count -gt 0 -and [DateTime]::UtcNow -lt $deadline)
    Check (@($history | Where-Object { $_.status -eq 'Simulated' }).Count -eq 2) 'Simulation must exercise persisted dispatch without claiming actual delivery.'
    Check (@(Request $owner 'clinic/whatsapp/deliveries' 'GET' $null 200 $other.id).Count -eq 0) 'Delivery history must be clinic-scoped.'

    $future = [DateTimeOffset]::UtcNow.AddHours(3)
    $futureRequest = @{ patientId = $patient.id; startsAt = $future.ToString('o'); reason = 'General consultation'; clinicianName = 'vet'; clinicianObjectId = 'vet'; durationMinutes = 30 }
    $futureAppointment = Request $staff 'appointments' 'POST' $futureRequest 201
    $reminders = @(Request $staff 'clinic/whatsapp/deliveries') | Where-Object { $_.kind -eq 'AppointmentReminder' -and $_.status -eq 'Queued' }
    Check ($reminders.Count -eq 2 -and [Math]::Abs((([DateTimeOffset]$reminders[0].scheduledFor) - $future.AddMinutes(-30)).TotalSeconds) -lt 1) 'Reminders must be persisted for exactly 30 minutes before the clinic appointment instant.'
    $futureRequest.startsAt = $future.AddHours(1).ToString('o')
    $futureRequest.expectedVersion = $futureAppointment.version
    $rescheduled = Request $staff "appointments/$($futureAppointment.id)" 'PUT' $futureRequest
    $rescheduledReminders = @(Request $staff 'clinic/whatsapp/deliveries') | Where-Object { $_.kind -eq 'AppointmentReminder' -and $_.status -eq 'Queued' }
    Check ($rescheduledReminders.Count -eq 2 -and [Math]::Abs((([DateTimeOffset]$rescheduledReminders[0].scheduledFor) - $future.AddHours(1).AddMinutes(-30)).TotalSeconds) -lt 1) 'Rescheduling must replace old reminders with the new due instant.'
    $futureRequest.status = 'Cancelled'; $futureRequest.expectedVersion = $rescheduled.version
    $null = Request $staff "appointments/$($futureAppointment.id)" 'PUT' $futureRequest
    $cancelledReminders = @(Request $staff 'clinic/whatsapp/deliveries') | Where-Object { $_.kind -eq 'AppointmentReminder' -and $_.status -eq 'Cancelled' }
    Check ($cancelledReminders.Count -eq 4) 'Rescheduling and cancelling an appointment must invalidate both sets of reminders.'
    $badHook = Invoke-WebRequest "$staff/api/whatsapp/webhook" -Method Post -ContentType 'application/json' -Body '{}' -SkipHttpErrorCheck
    Check ($badHook.StatusCode -eq 401) 'Unsigned webhook payloads must be rejected.'
    $hookBody = ConvertTo-Json @{ entry = @(@{ changes = @(@{ value = @{ metadata = @{ phone_number_id = '10001' }
        messages = @(@{ from = '525555010000'; text = @{ body = 'STOP' } }) } }) }) } -Depth 20 -Compress
    $hookBytes = [Text.Encoding]::UTF8.GetBytes($hookBody)
    $hash = [Security.Cryptography.HMACSHA256]::HashData([Text.Encoding]::UTF8.GetBytes('local-test-webhook-secret'), $hookBytes)
    $null = Invoke-WebRequest "$staff/api/whatsapp/webhook" -Method Post -ContentType 'application/json' -Body $hookBytes -Headers @{
        'X-Hub-Signature-256' = 'sha256=' + [Convert]::ToHexString($hash).ToLowerInvariant()
    }
    $revoked = Request $staff $permissionPath
    Check (!$revoked.allowed -and $revoked.version -gt $permission.version) 'A signed WhatsApp opt-out must revoke permission before later dispatches.'
    Check (!(Request $staff "guardians/$($excludedGuardian.id)/whatsapp").allowed) 'Opting out a shared phone must revoke every matching guardian permission.'

    $cancelled = Request $vet "patients/$($patient.id)/consultations" 'POST' @{ clinicianObjectId = 'vet' } 201
    $cancelled = Request $vet "consultations/$($cancelled.id)"
    $null = Request $vet "consultations/$($cancelled.id)/cancel" 'POST' @{ reason = 'Created by mistake'; expectedVersion = $cancelled.version } 204
    $cancelled = Request $staff "consultations/$($cancelled.id)"
    Check ($cancelled.status -eq 'Cancelled' -and $cancelled.cancellationReason -eq 'Created by mistake') 'Cancellation must retain history and reason.'
    $save.expectedVersion = $cancelled.version
    $null = Request $vet "consultations/$($cancelled.id)" 'PUT' $save 409
    $null = Request $admin "consultations/$($cancelled.id)" 'PUT' $save 403
    Write-Host "Clinical workflow verification passed: $script:checks checks."
} finally {
    foreach ($process in $processes) {
        if (!$process.HasExited) { Stop-Process -Id $process.Id -Force; $process.WaitForExit() }
        $process.Dispose()
    }
    if (Test-Path $directory) { Remove-Item -LiteralPath $directory -Recurse -Force }
}
