#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#ifndef Stage
  #error Pass /DStage=<folder with the packaged app>
#endif
#ifndef OutDir
  #define OutDir "."
#endif
#ifndef RepoRoot
  #define RepoRoot "..\.."
#endif
#ifndef IconFile
  #define IconFile RepoRoot + "\app\assets\icon.ico"
#endif

[Setup]
AppId={{34B3DE08-3D5C-4257-A22F-D453CB2F9531}
AppName=ZTLLocal
AppVersion={#AppVersion}
AppVerName=ZTLLocal {#AppVersion}
AppPublisher=ZTLLocal contributors
AppPublisherURL=https://github.com/ZTLLocal/ZTLLocal
AppSupportURL=https://github.com/ZTLLocal/ZTLLocal/issues
AppUpdatesURL=https://github.com/ZTLLocal/ZTLLocal/releases
VersionInfoVersion={#AppVersion}
VersionInfoCompany=ZTLLocal contributors
VersionInfoDescription=ZTLLocal Setup
VersionInfoProductName=ZTLLocal
VersionInfoProductVersion={#AppVersion}
DefaultDirName={autopf}\ZTLLocal
DefaultGroupName=ZTLLocal
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableDirPage=no
DisableReadyPage=no
LicenseFile={#RepoRoot}\LICENSE
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog commandline
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
WizardStyle=classic
SetupIconFile={#IconFile}
UninstallDisplayIcon={app}\ZTLLocal.exe
UninstallDisplayName=ZTLLocal
OutputDir={#OutDir}
OutputBaseFilename=ZTLLocal-Win64-Setup
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes
CloseApplications=yes
RestartApplications=no

[Messages]
LicenseAccepted=I &agree to the terms of the MIT License
LicenseNotAccepted=I &do not agree

[Tasks]
Name: "startmenu"; Description: "Create a &Start menu shortcut"; GroupDescription: "Shortcuts:"
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"

[InstallDelete]
Type: filesandordirs; Name: "{app}\resources\app"

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\ZTLLocal"; Filename: "{app}\ZTLLocal.exe"; IconFilename: "{app}\resources\app\assets\icon.ico"; Tasks: startmenu
Name: "{autodesktop}\ZTLLocal"; Filename: "{app}\ZTLLocal.exe"; IconFilename: "{app}\resources\app\assets\icon.ico"; Tasks: desktopicon

[Run]
Filename: "{win}\explorer.exe"; Parameters: """{app}\ZTLLocal.exe"""; Description: "Launch ZTLLocal"; Flags: nowait postinstall skipifsilent
Filename: "{win}\explorer.exe"; Parameters: """{app}\ZTLLocal.exe"""; Flags: nowait; Check: IsUpdate

[UninstallDelete]
Type: filesandordirs; Name: "{app}\resources"

[Code]
function IsUpdate: Boolean;
begin
  Result := ExpandConstant('{param:UPDATE|0}') = '1';
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Data, Models: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    Data := ExpandConstant('{userappdata}\ZTLLocal');
    Models := ExpandConstant('{localappdata}\ZTLLocal');
    if (not UninstallSilent) and (DirExists(Data) or DirExists(Models)) then
      if MsgBox('Do you also want to delete your downloaded AI models, chats and settings?' + #13#10#13#10 + 'They are kept by default, so installing ZTLLocal again picks them up. Deleting them cannot be undone.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      begin
        DelTree(Data, True, True, True);
        DelTree(Models, True, True, True);
      end;
  end;
end;
