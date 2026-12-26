// 662 keV photons through 10 mm of Pb, Cu and Al. Usage: plates <events> <out.root|out.csv> [verbose]
#include "PlatesDetector.hh"
#include "../geant4-helper/TrackScopeWriter.hh"
#include "G4EmStandardPhysics_option4.hh"
#include "G4Event.hh"
#include "G4GDMLParser.hh"
#include "G4Gamma.hh"
#include "G4ParticleGun.hh"
#include "G4RunManager.hh"
#include "G4UImanager.hh"
#include "G4UserRunAction.hh"
#include "G4UserSteppingAction.hh"
#include "G4VModularPhysicsList.hh"
#include "G4VUserActionInitialization.hh"
#include "G4VUserPrimaryGeneratorAction.hh"
struct Physics : G4VModularPhysicsList { Physics() { RegisterPhysics(new G4EmStandardPhysics_option4()); SetDefaultCutValue(0.05 * mm); } };
struct Gun : G4VUserPrimaryGeneratorAction { G4ParticleGun g{1}; Gun() { g.SetParticleDefinition(G4Gamma::Definition()); g.SetParticleEnergy(662 * keV); g.SetParticleMomentumDirection({0, 0, 1}); }
  void GeneratePrimaries(G4Event* e) override { g.SetParticlePosition({0, (1 - e->GetEventID() % 3) * 9. * cm, -18 * cm}); g.GeneratePrimaryVertex(e); } };
G4String gFile;
struct Run : G4UserRunAction { Run() { TrackScopeWriter::Book(); } void BeginOfRunAction(const G4Run*) override { TrackScopeWriter::Open(gFile); } void EndOfRunAction(const G4Run*) override { TrackScopeWriter::Close(); } };
struct Stepping : G4UserSteppingAction { void UserSteppingAction(const G4Step* s) override { TrackScopeWriter::Fill(s); } };
struct Actions : G4VUserActionInitialization { void Build() const override { SetUserAction(new Gun); SetUserAction(new Run); SetUserAction(new Stepping); } };
int main(int c, char** v)
{
  gFile = v[2]; G4RunManager rm; auto d = new PlatesDetector; rm.SetUserInitialization(d); rm.SetUserInitialization(new Physics); rm.SetUserInitialization(new Actions); rm.Initialize();
  if (c > 3 && G4String(v[3]) == "verbose") G4UImanager::GetUIpointer()->ApplyCommand("/tracking/verbose 1");
  if (c > 3 && G4String(v[3]) == "gdml") { G4GDMLParser p; p.Write("plates.gdml", G4TransportationManager::GetTransportationManager()->GetNavigatorForTracking()->GetWorldVolume(), false); }
  rm.BeamOn(atoi(v[1]));
}
