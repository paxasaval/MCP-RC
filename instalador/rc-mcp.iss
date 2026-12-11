; Instalador de "RC Riesgo Crediticio para IA" (IDCE).
; Instala rc-mcp.exe para el usuario actual (sin permisos de administrador), valida las
; credenciales contra el SSO, las guarda cifradas (DPAPI) y registra el servidor MCP en
; Claude Desktop y/o Cursor.
;
; Se compila con scripts/construir-instalador.mjs, que pasa estos valores por cooperativa:
;   /DAppVersion=0.4.0 /DCooperativa=COCA /DApiUrl=... /DSsoUrl=... /DInstitucion=12019

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef Cooperativa
  #define Cooperativa "Generico"
#endif
#ifndef ApiUrl
  #define ApiUrl ""
#endif
#ifndef SsoUrl
  #define SsoUrl ""
#endif
#ifndef Institucion
  #define Institucion ""
#endif

[Setup]
AppId={{6B0F3C2E-8D4A-4E51-9C7B-2A1E5F0D9B34}
AppName=RC Riesgo Crediticio para IA
AppVersion={#AppVersion}
AppPublisher=IDCE Consulting
AppPublisherURL=https://idceconsulting.com
DefaultDirName={localappdata}\IDCE\RC-MCP
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist-instalador
OutputBaseFilename=RC-IA-Instalador-{#Cooperativa}-{#AppVersion}
Compression=lzma2/ultra
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName=RC Riesgo Crediticio para IA (IDCE)
UninstallDisplayIcon={app}\rc-mcp.exe
CloseApplications=yes
; El ejecutable no está firmado todavía: Windows SmartScreen puede advertir al abrirlo.

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Files]
Source: "..\build\rc-mcp.exe"; DestDir: "{app}"; Flags: ignoreversion

[UninstallRun]
; Quita el servidor de la configuración de Claude Desktop y Cursor.
Filename: "{app}\rc-mcp.exe"; Parameters: "desregistrar"; Flags: runhidden waituntilterminated; RunOnceId: "Desregistrar"

[UninstallDelete]
Type: files; Name: "{app}\config.json"

[Code]
var
  ConexionPage: TInputQueryWizardPage;
  CredencialesPage: TInputQueryWizardPage;
  AppsPage: TInputOptionWizardPage;

function TieneClaude(): Boolean;
var
  Busqueda: TFindRec;
begin
  Result := DirExists(ExpandConstant('{localappdata}\Claude-Data')) or DirExists(ExpandConstant('{userappdata}\Claude'));
  if not Result and FindFirst(ExpandConstant('{localappdata}\Packages\Claude_*'), Busqueda) then
  begin
    Result := True;
    FindClose(Busqueda);
  end;
end;

{ ¿Hay un proceso con ese nombre ejecutándose? (consulta WMI) }
function ProcesoActivo(Nombre: String): Boolean;
var
  Localizador, WMI, Procesos: Variant;
begin
  try
    Localizador := CreateOleObject('WbemScripting.SWbemLocator');
    WMI := Localizador.ConnectServer('.', 'root\CIMV2');
    Procesos := WMI.ExecQuery('SELECT ProcessId FROM Win32_Process WHERE Name = ''' + Nombre + '''');
    Result := Procesos.Count > 0;
  except
    Result := False;
  end;
end;

{ Claude y Cursor reescriben su archivo de configuración al cerrarse: si siguen abiertos
  mientras se registra el servidor, borran la entrada. Se pide cerrarlos antes. }
function AppsCerradas(): Boolean;
var
  Abiertas: String;
begin
  repeat
    Abiertas := '';
    if AppsPage.Values[0] and ProcesoActivo('claude.exe') then
      Abiertas := Abiertas + #13#10 + '• Claude Desktop: clic derecho en su icono junto al reloj → Salir (cerrar la ventana no basta).';
    if AppsPage.Values[1] and ProcesoActivo('Cursor.exe') then
      Abiertas := Abiertas + #13#10 + '• Cursor: menú File → Exit.';
    Result := Abiertas = '';
    if not Result then
      if MsgBox('Antes de continuar, cierra por completo:' + Abiertas + #13#10#13#10 +
        'Si siguen abiertas, borrarán la configuración de RC al cerrarse.', mbInformation, MB_RETRYCANCEL) = IDCANCEL then
        Exit;
  until Result;
end;

function TieneCursor(): Boolean;
begin
  Result := DirExists(ExpandConstant('{%USERPROFILE}\.cursor')) or DirExists(ExpandConstant('{localappdata}\Programs\cursor'));
end;

procedure InitializeWizard();
begin
  ConexionPage := CreateInputQueryPage(wpWelcome,
    'Conexión con RC', 'Servidor de Riesgo Crediticio de tu cooperativa',
    'Estos datos los entrega IDCE o el área de TI. Normalmente no hay que cambiarlos.');
  ConexionPage.Add('URL de la API de RC:', False);
  ConexionPage.Add('URL del SSO:', False);
  ConexionPage.Add('Código de institución:', False);
  ConexionPage.Values[0] := GetPreviousData('ApiUrl', '{#ApiUrl}');
  ConexionPage.Values[1] := GetPreviousData('SsoUrl', '{#SsoUrl}');
  ConexionPage.Values[2] := GetPreviousData('Institucion', '{#Institucion}');

  CredencialesPage := CreateInputQueryPage(ConexionPage.ID,
    'Tu usuario de RC', 'Las mismas credenciales con las que entras a RC',
    'Se validarán contra el SSO al pulsar Siguiente. La contraseña se guarda cifrada y solo tu usuario de Windows puede leerla.' + #13#10 +
    'Atención: varios intentos fallidos bloquean el usuario en el SSO.');
  CredencialesPage.Add('Usuario:', False);
  CredencialesPage.Add('Contraseña:', True);
  CredencialesPage.Values[0] := GetPreviousData('Usuario', '');

  AppsPage := CreateInputOptionPage(CredencialesPage.ID,
    'Aplicaciones de IA', '¿Dónde quieres usar RC?',
    'Se marcan las aplicaciones detectadas en este equipo.', False, False);
  AppsPage.Add('Claude Desktop');
  AppsPage.Add('Cursor');
  AppsPage.Values[0] := TieneClaude();
  AppsPage.Values[1] := TieneCursor();
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'ApiUrl', ConexionPage.Values[0]);
  SetPreviousData(PreviousDataKey, 'SsoUrl', ConexionPage.Values[1]);
  SetPreviousData(PreviousDataKey, 'Institucion', ConexionPage.Values[2]);
  SetPreviousData(PreviousDataKey, 'Usuario', CredencialesPage.Values[0]);
end;

{ Ejecuta "rc-mcp.exe configurar". Las credenciales viajan en un archivo temporal que
  el ejecutable borra al leerlo, nunca por la línea de comandos. }
function Configurar(Exe: String; SoloProbar: Boolean; var Mensaje: String): Integer;
var
  Entrada, Salida, Parametros: String;
  Lineas: TArrayOfString;
  Texto: AnsiString;
begin
  Entrada := ExpandConstant('{tmp}\rc-entrada.txt');
  Salida := ExpandConstant('{tmp}\rc-salida.txt');
  SetArrayLength(Lineas, 5);
  Lineas[0] := Trim(ConexionPage.Values[0]);
  Lineas[1] := Trim(ConexionPage.Values[1]);
  Lineas[2] := Trim(ConexionPage.Values[2]);
  Lineas[3] := Trim(CredencialesPage.Values[0]);
  Lineas[4] := CredencialesPage.Values[1];
  SaveStringsToUTF8File(Entrada, Lineas, False);
  DeleteFile(Salida);
  Parametros := 'configurar --entrada "' + Entrada + '" --salida "' + Salida + '"';
  if SoloProbar then Parametros := Parametros + ' --solo-probar';
  if not Exec(Exe, Parametros, '', SW_HIDE, ewWaitUntilTerminated, Result) then Result := -1;
  DeleteFile(Entrada);
  Mensaje := '';
  if LoadStringFromFile(Salida, Texto) then Mensaje := Texto;
  DeleteFile(Salida);
end;

function MensajeDe(Codigo: Integer; Detalle: String): String;
begin
  case Codigo of
    1: Result := 'Completa la URL de la API, la URL del SSO, la institución, el usuario y la contraseña.';
    10: Result := 'Usuario o contraseña incorrectos. Revisa los datos antes de reintentar: varios intentos fallidos bloquean el usuario.';
    11: Result := 'Tu usuario no tiene perfil en Riesgo Crediticio. Pide acceso al administrador del SSO.';
    12: Result := 'Debes cambiar tu contraseña en el SSO de IDCE antes de continuar.';
    20: Result := 'No se pudo conectar con el SSO. Revisa la URL del SSO y que estés en la red de la cooperativa.';
    21: Result := 'Las credenciales son correctas, pero no se pudo conectar con la API de RC. Revisa su URL.';
  else
    Result := 'No se pudo validar la conexión (código ' + IntToStr(Codigo) + ').' + #13#10 + Detalle;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Codigo: Integer;
  Detalle: String;
begin
  Result := True;
  if CurPageID = CredencialesPage.ID then
  begin
    ExtractTemporaryFile('rc-mcp.exe');
    WizardForm.NextButton.Enabled := False;
    try
      Codigo := Configurar(ExpandConstant('{tmp}\rc-mcp.exe'), True, Detalle);
    finally
      WizardForm.NextButton.Enabled := True;
    end;
    if Codigo <> 0 then
    begin
      MsgBox(MensajeDe(Codigo, Detalle), mbError, MB_OK);
      Result := False;
    end;
  end
  else if CurPageID = AppsPage.ID then
  begin
    if not AppsPage.Values[0] and not AppsPage.Values[1] then
    begin
      MsgBox('Elige al menos una aplicación.', mbInformation, MB_OK);
      Result := False;
    end
    else
      Result := AppsCerradas();
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Codigo: Integer;
  Detalle, Clientes: String;
begin
  if CurStep = ssPostInstall then
  begin
    Codigo := Configurar(ExpandConstant('{app}\rc-mcp.exe'), False, Detalle);
    if Codigo <> 0 then
    begin
      MsgBox('No se pudo guardar la configuración: ' + MensajeDe(Codigo, Detalle), mbError, MB_OK);
      Exit;
    end;
    Clientes := '';
    if AppsPage.Values[0] then Clientes := Clientes + ' --claude';
    if AppsPage.Values[1] then Clientes := Clientes + ' --cursor';
    if not Exec(ExpandConstant('{app}\rc-mcp.exe'), 'registrar' + Clientes, '', SW_HIDE, ewWaitUntilTerminated, Codigo) or (Codigo <> 0) then
      MsgBox('No se pudo registrar RC en las aplicaciones elegidas.', mbError, MB_OK);
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpFinished then
    WizardForm.FinishedLabel.Caption :=
      'RC quedó instalado y conectado.' + #13#10#13#10 +
      'Abre Claude Desktop y revisa Configuración → Desarrollador: debe aparecer "rc-riesgo-crediticio".' + #13#10 +
      'En Cursor: Settings → MCP.' + #13#10#13#10 +
      'Prueba preguntando: "¿Cómo cerró la mora el último mes?"' + #13#10#13#10 +
      'Para cambiar tu contraseña o la conexión, vuelve a ejecutar este instalador.';
end;
