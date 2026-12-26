from pathlib import Path
import subprocess,os,socket,time,sys
D=Path(r'C:\projects\DutySync\artifacts\consumption-independent-20261217')
with socket.socket() as s:
 try:s.bind(('127.0.0.1',8196))
 except OSError:raise SystemExit('Port already occupied; do not attach to an unknown emulator')
with (D/'firestore-local.log').open('w') as log:
 process=subprocess.Popen(['java','-jar',r'C:\Users\abdul\.cache\firebase\emulators\cloud-firestore-emulator-v1.20.4.jar','--host','127.0.0.1','--port','8196','--project_id','demo-dutysync-differential','--single_project_mode','true','--single_project_mode_error','true'],stdout=log,stderr=subprocess.STDOUT)
 try:
  for attempt in range(80):
   if process.poll() is not None:raise RuntimeError('Local emulator exited; see firestore-local.log')
   try:
    with socket.create_connection(('127.0.0.1',8196),timeout=.3):break
   except OSError:time.sleep(.25)
  else:raise RuntimeError('Local emulator did not become ready')
  env=os.environ.copy();env['GCLOUD_PROJECT']='demo-dutysync-differential';env['FIRESTORE_EMULATOR_HOST']='127.0.0.1:8196';env.pop('GOOGLE_APPLICATION_CREDENTIALS',None);env['METADATA_SERVER_DETECTION']='none'
  with (D/'differential-coverage-emulator.log').open('w') as output:r=subprocess.run(['node','scripts/consumption-differential-coverage-emulator.cjs'],cwd=r'C:\projects\DutySync',env=env,stdout=output,stderr=subprocess.STDOUT,timeout=90)
 finally:
  process.terminate()
  try:process.wait(timeout=10)
  except subprocess.TimeoutExpired:process.kill();process.wait()
print((D/'differential-coverage-emulator.log').read_text());sys.exit(r.returncode)
