#define AppName "Price Change Explainer Extended"
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#define DataFolder "PriceChangeExplainerExtended"

[Setup]
AppId={{B3E8C1A4-7D2F-4E91-A6C5-2F8D0B4E7A13}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Muhammad Hariz Bin Zulkarnain
PrivilegesRequired=lowest
DefaultDirName={autopf}\PriceChangeExplainerExtended
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=PriceChangeExplainerExtended-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName={#AppName}
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "build\*"; Excludes: "sample_data"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "build\sample_data\*"; DestDir: "{app}\sample_data"; Attribs: readonly; Flags: recursesubdirs ignoreversion overwritereadonly uninsremovereadonly

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; Description: "Open {#AppName} now"; Flags: nowait postinstall skipifsilent

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{userappdata}\{#DataFolder}');
    if DirExists(DataDir) then
      if SuppressibleMsgBox('Also remove my data?' + #13#10#13#10 +
                            'The database with the accounts, submissions and audit log, your settings and the logs are in ' + DataDir + '.' + #13#10 +
                            'Choose No to keep them for the next time you install the app.',
                            mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
