#include <windows.h>
#include <stdio.h>
#include "onnxruntime_c_api.h"
static const OrtApi* a;
static OrtEnv* env;
static OrtSession* s[2];
static OrtMemoryInfo* info;
static char* names[2][2];
#define TRY(e) do{OrtStatus *err=(e); if(err){fprintf(stderr,"%s\n",a->GetErrorMessage(err));a->ReleaseStatus(err);return 1;}}while(0)
int init_ort(const wchar_t* dll,const wchar_t* mobile,const wchar_t* ocr){
 HMODULE lib=LoadLibraryExW(dll,NULL,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
 if(!lib)return 1;
 const OrtApiBase* (__stdcall *api)(void)=(void*)GetProcAddress(lib,"OrtGetApiBase");
 if(!api||!(a=api()->GetApi(22)))return 2;
 TRY(a->CreateEnv(ORT_LOGGING_LEVEL_ERROR,"scanner",&env));
 OrtSessionOptions* opt=NULL;OrtAllocator* allocator;
 TRY(a->GetAllocatorWithDefaultOptions(&allocator));
 TRY(a->CreateSessionOptions(&opt));TRY(a->SetIntraOpNumThreads(opt,4));
 TRY(a->CreateCpuMemoryInfo(OrtArenaAllocator,OrtMemTypeDefault,&info));
 for(int i=0;i<2;i++){if(!i&&!*mobile)continue;
 TRY(a->CreateSession(env,i?ocr:mobile,opt,&s[i]));
 TRY(a->SessionGetInputName(s[i],0,allocator,&names[i][0]));
 TRY(a->SessionGetOutputName(s[i],0,allocator,&names[i][1]));
 }
 a->ReleaseSessionOptions(opt);return 0;
}
int infer(int i,float* input,int n,int w,float* result,int cap){
 OrtValue *x=NULL,*y=NULL;int64_t shape[]={n,3,i?48:96,w};
 TRY(a->CreateTensorWithDataAsOrtValue(info,input,n*3*shape[2]*w*sizeof(float),shape,4,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&x));
 TRY(a->Run(s[i],NULL,(const char*const*)names[i],(const OrtValue*const*)&x,1,(const char*const*)&names[i][1],1,&y));
 float* data;OrtTensorTypeAndShapeInfo* t;
 TRY(a->GetTensorTypeAndShape(y,&t));size_t len;
 TRY(a->GetTensorShapeElementCount(t,&len));
 TRY(a->GetTensorMutableData(y,(void**)&data));
 int used=0;
 if(!i&&len==n*576&&cap>=len){memcpy(result,data,len*sizeof(float));used=(int)len;}
 if(i&&len%(6625*n)==0&&cap>=2*(len/6625)){
 for(size_t j=0;j<len;j+=6625){
 int best=0;
 for(int k=1;k<6625;k++)if(data[j+k]>data[j+best])best=k;
 result[used++]=(float)best;result[used++]=data[j+best];
 }}
 a->ReleaseTensorTypeAndShapeInfo(t);a->ReleaseValue(x);a->ReleaseValue(y);return -used;
}