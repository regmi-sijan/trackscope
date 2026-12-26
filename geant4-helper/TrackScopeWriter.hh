// Writes every Geant4 step in the column layout TrackScope opens without any setup.
//
//   RunAction::RunAction()              { TrackScopeWriter::Book(); }
//   RunAction::BeginOfRunAction(...)    { TrackScopeWriter::Open("tracks.root"); }   // or "tracks.csv"
//   RunAction::EndOfRunAction(...)      { TrackScopeWriter::Close(); }
//   SteppingAction::UserSteppingAction(const G4Step* step) { TrackScopeWriter::Fill(step); }
//
// The file ending picks the format. If you already have ntuples, call Book() first or pass your own ntuple id to Fill().
#ifndef TRACKSCOPE_WRITER_HH
#define TRACKSCOPE_WRITER_HH
#include "G4AnalysisManager.hh"
#include "G4Event.hh"
#include "G4EventManager.hh"
#include "G4ParticleDefinition.hh"
#include "G4Step.hh"
#include "G4SystemOfUnits.hh"
#include "G4Track.hh"
#include "G4VProcess.hh"

namespace TrackScopeWriter {
inline void Book()
{
  auto am = G4AnalysisManager::Instance();
  am->CreateNtuple("steps", "Geant4 steps (mm, ns, MeV)");
  for (auto n : {"event", "track", "parent", "step", "pdg"}) am->CreateNtupleIColumn(n);
  for (auto n : {"particle", "process", "volume"}) am->CreateNtupleSColumn(n);
  for (auto n : {"x0", "y0", "z0", "x1", "y1", "z1", "t1", "ekin0", "ekin1", "edep"}) am->CreateNtupleDColumn(n);
  am->FinishNtuple();
}
inline void Open(const G4String& file) { G4AnalysisManager::Instance()->OpenFile(file); }
inline void Fill(const G4Step* step, G4int id = 0)
{
  auto am = G4AnalysisManager::Instance();
  auto tr = step->GetTrack();
  auto a = step->GetPreStepPoint(), b = step->GetPostStepPoint();
  auto ev = G4EventManager::GetEventManager()->GetConstCurrentEvent();
  auto pr = b->GetProcessDefinedStep();
  G4int c = 0;
  am->FillNtupleIColumn(id, c++, ev ? ev->GetEventID() : 0);
  am->FillNtupleIColumn(id, c++, tr->GetTrackID());
  am->FillNtupleIColumn(id, c++, tr->GetParentID());
  am->FillNtupleIColumn(id, c++, tr->GetCurrentStepNumber());  // lets TrackScope notice missing steps
  am->FillNtupleIColumn(id, c++, tr->GetDefinition()->GetPDGEncoding());
  am->FillNtupleSColumn(id, c++, tr->GetDefinition()->GetParticleName());
  am->FillNtupleSColumn(id, c++, pr ? pr->GetProcessName() : G4String("none"));
  am->FillNtupleSColumn(id, c++, a->GetPhysicalVolume() ? a->GetPhysicalVolume()->GetName() : G4String("none"));
  for (auto p : {a, b}) for (G4int k = 0; k < 3; ++k) am->FillNtupleDColumn(id, c++, p->GetPosition()[k] / mm);
  am->FillNtupleDColumn(id, c++, b->GetGlobalTime() / ns);
  am->FillNtupleDColumn(id, c++, a->GetKineticEnergy() / MeV);
  am->FillNtupleDColumn(id, c++, b->GetKineticEnergy() / MeV);
  am->FillNtupleDColumn(id, c++, step->GetTotalEnergyDeposit() / MeV);
  am->AddNtupleRow(id);
}
inline void Close() { auto am = G4AnalysisManager::Instance(); am->Write(); am->CloseFile(); }
}  // namespace TrackScopeWriter
#endif
